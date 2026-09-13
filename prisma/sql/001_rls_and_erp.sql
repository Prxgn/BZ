-- =====================================================================
-- Ticket Ledger — Phase 1-3 architecture extension
--
-- This is written as an EXTENSION to the live schema, not a greenfield
-- init script. The 25 tables already in production (Store, Book, Reading,
-- PosDay, Purchase, ...) are referenced, not recreated — running a
-- from-scratch DDL against this database would drop a working store's
-- ledger.
--
-- Ordering matters: RLS first (so new tables are born protected), then
-- the ERP gaps, then lottery variance.
-- =====================================================================

BEGIN;

-- =====================================================================
-- PHASE 1 — ROW-LEVEL SECURITY
--
-- The app already scopes every query by storeId (lib/modules/crud.ts and
-- the lottery routes). RLS is defense in depth: it moves the guarantee
-- from "every developer remembered the WHERE clause" to "the database
-- refuses regardless". A single missed filter in future code becomes a
-- returned-zero-rows bug instead of a cross-store data leak.
-- =====================================================================

-- The tenant for the current transaction. Set per request by the app,
-- never by user input. Using a GUC (rather than a session role per
-- tenant) because the app talks to Postgres through a shared pool.
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '') $$;

-- Applies the same policy shape to every tenant table. Written as a loop
-- rather than 30 copy-pasted blocks so a new table can't be given a
-- subtly different policy by accident.
DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'Book', 'DailyReport', 'Game', 'SettlementAdjustment', 'SettlementWeek',
    'PosDay', 'PosConnection', 'Vendor', 'Department', 'ExpenseAccount',
    'BankAccount', 'Purchase', 'Expense', 'FuelPurchase', 'DailySale',
    'BankTxn', 'StoreDocument', 'ScanDataWeek', 'User'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    -- FORCE matters: without it, the table owner (which is what the app's
    -- connection role usually is on a managed Postgres) silently bypasses
    -- every policy, and the protection is decorative.
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING ("storeId" = current_tenant_id())
        WITH CHECK ("storeId" = current_tenant_id())
    $f$, t);
  END LOOP;
END $$;

-- Child tables have no storeId of their own; they inherit the parent's
-- tenancy. Denormalizing storeId onto them would be faster to check but
-- introduces the possibility of the two disagreeing.
DO $$
DECLARE
  spec record;
  child_specs text[][] := ARRAY[
    ARRAY['Reading',       'Book',     'bookId'],
    ARRAY['PurchaseLine',  'Purchase', 'purchaseId'],
    ARRAY['PosDepartment', 'PosDay',   'posDayId'],
    ARRAY['PosFuel',       'PosDay',   'posDayId'],
    ARRAY['PosTender',     'PosDay',   'posDayId']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(child_specs, 1) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', child_specs[i][1]);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', child_specs[i][1]);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', child_specs[i][1]);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING (EXISTS (
          SELECT 1 FROM %I p
          WHERE p.id = %I.%I AND p."storeId" = current_tenant_id()
        ))
    $f$, child_specs[i][1], child_specs[i][2], child_specs[i][1], child_specs[i][3]);
  END LOOP;
END $$;

-- The Store row itself: a tenant may read only its own.
ALTER TABLE "Store" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Store" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "Store";
CREATE POLICY tenant_isolation ON "Store"
  USING (id = current_tenant_id())
  WITH CHECK (id = current_tenant_id());

-- Migrations and the login lookup (which must find a user *before* a
-- tenant is known) need to bypass RLS. A dedicated role keeps that
-- exemption narrow and auditable rather than granting it to the app.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ticketledger_admin') THEN
    CREATE ROLE ticketledger_admin NOLOGIN BYPASSRLS;
  END IF;
END $$;

-- =====================================================================
-- PHASE 2 — SHIFT & CASH RECONCILIATION
--
-- Today the app reconciles a whole day (DailySale). Over/short at the day
-- level tells you money is missing but not who was on the register, which
-- is the entire operational point. Shift-level closes that gap.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "Cashier" (
  id          text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"   text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  name        text NOT NULL,
  "posClerkId" text NOT NULL DEFAULT '',   -- maps to the operator id the register reports
  active      boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Cashier_store_idx" ON "Cashier"("storeId");

CREATE TABLE IF NOT EXISTS "Shift" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "businessDate" text NOT NULL,                       -- YYYY-MM-DD
  "shiftNumber" integer NOT NULL DEFAULT 1,
  "cashierId"   text REFERENCES "Cashier"(id) ON DELETE SET NULL,
  "startedAt"   timestamptz,
  "endedAt"     timestamptz,

  "openingFloat" numeric(12,2) NOT NULL DEFAULT 0,
  "cashCounted"  numeric(12,2) NOT NULL DEFAULT 0,
  "posCashSales" numeric(12,2) NOT NULL DEFAULT 0,    -- what the register says
  "safeDrops"    numeric(12,2) NOT NULL DEFAULT 0,
  "payouts"      numeric(12,2) NOT NULL DEFAULT 0,
  "lotteryPaid"  numeric(12,2) NOT NULL DEFAULT 0,

  -- Stored rather than computed on read so a historical shift keeps the
  -- number it was closed with, even if the formula is later refined.
  "expectedCash" numeric(12,2) NOT NULL DEFAULT 0,
  "overShort"    numeric(12,2) NOT NULL DEFAULT 0,

  notes text NOT NULL DEFAULT '',
  UNIQUE ("storeId", "businessDate", "shiftNumber")
);
CREATE INDEX IF NOT EXISTS "Shift_store_date_idx" ON "Shift"("storeId", "businessDate");
CREATE INDEX IF NOT EXISTS "Shift_cashier_idx" ON "Shift"("cashierId");

CREATE TABLE IF NOT EXISTS "SafeDrop" (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"  text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "shiftId"  text REFERENCES "Shift"(id) ON DELETE SET NULL,
  "droppedAt" timestamptz NOT NULL DEFAULT now(),
  amount     numeric(12,2) NOT NULL DEFAULT 0,
  envelope   text NOT NULL DEFAULT '',
  verified   boolean NOT NULL DEFAULT false,
  notes      text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "SafeDrop_store_idx" ON "SafeDrop"("storeId");

-- =====================================================================
-- PHASE 2 — FUEL & JOBBER ACCOUNTING
--
-- Fuel loss is measured, not observed: book gallons (deliveries minus
-- metered sales) against stick/ATG readings. A persistent gap is a leak,
-- a theft, or a miscalibrated meter — all expensive, none visible without
-- this reconciliation.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "FuelTank" (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"  text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "tankNumber" integer NOT NULL,
  grade      text NOT NULL,                            -- REG | MID | PRE | DSL
  capacity   numeric(12,3) NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  UNIQUE ("storeId", "tankNumber")
);

CREATE TABLE IF NOT EXISTS "TankReading" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "tankId"      text NOT NULL REFERENCES "FuelTank"(id) ON DELETE CASCADE,
  "businessDate" text NOT NULL,
  "stickGallons" numeric(12,3),                         -- manual dip
  "atgGallons"   numeric(12,3),                         -- automatic tank gauge
  "waterInches"  numeric(8,3),
  source        text NOT NULL DEFAULT 'manual',         -- manual | atg | import
  UNIQUE ("storeId", "tankId", "businessDate")
);
CREATE INDEX IF NOT EXISTS "TankReading_store_date_idx" ON "TankReading"("storeId", "businessDate");

-- Bill of Lading — what the carrier says was actually dropped, which is
-- routinely not what the invoice says.
CREATE TABLE IF NOT EXISTS "FuelDelivery" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "tankId"      text REFERENCES "FuelTank"(id) ON DELETE SET NULL,
  "fuelPurchaseId" text REFERENCES "FuelPurchase"(id) ON DELETE SET NULL,
  "businessDate" text NOT NULL,
  "bolNumber"   text NOT NULL DEFAULT '',
  carrier       text NOT NULL DEFAULT '',
  "grossGallons" numeric(12,3) NOT NULL DEFAULT 0,
  "netGallons"   numeric(12,3) NOT NULL DEFAULT 0,
  "receivedGallons" numeric(12,3),                      -- tank rise actually observed
  notes         text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "FuelDelivery_store_date_idx" ON "FuelDelivery"("storeId", "businessDate");

CREATE TABLE IF NOT EXISTS "FuelVariance" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "tankId"      text NOT NULL REFERENCES "FuelTank"(id) ON DELETE CASCADE,
  "businessDate" text NOT NULL,
  "openGallons"     numeric(12,3) NOT NULL DEFAULT 0,
  "deliveredGallons" numeric(12,3) NOT NULL DEFAULT 0,
  "soldGallons"     numeric(12,3) NOT NULL DEFAULT 0,
  "bookGallons"     numeric(12,3) NOT NULL DEFAULT 0,   -- open + delivered - sold
  "actualGallons"   numeric(12,3) NOT NULL DEFAULT 0,   -- measured
  "varianceGallons" numeric(12,3) NOT NULL DEFAULT 0,   -- actual - book
  UNIQUE ("storeId", "tankId", "businessDate")
);
CREATE INDEX IF NOT EXISTS "FuelVariance_store_date_idx" ON "FuelVariance"("storeId", "businessDate");

CREATE TABLE IF NOT EXISTS "Jobber" (
  id        text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId" text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  name      text NOT NULL,
  "accountNo" text NOT NULL DEFAULT '',
  active    boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS "Jobber_store_idx" ON "Jobber"("storeId");

-- The jobber drafts one EFT covering many fuel loads net of card
-- settlement. Reconciling it means proving the draft equals the loads it
-- claims to cover.
CREATE TABLE IF NOT EXISTS "JobberEft" (
  id           text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"    text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "jobberId"   text REFERENCES "Jobber"(id) ON DELETE SET NULL,
  "draftDate"  text NOT NULL,
  "invoiceDate" text NOT NULL DEFAULT '',
  "refNumber"  text NOT NULL DEFAULT '',
  amount       numeric(12,2) NOT NULL DEFAULT 0,
  "creditsApplied" numeric(12,2) NOT NULL DEFAULT 0,
  reconciled   boolean NOT NULL DEFAULT false,
  notes        text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "JobberEft_store_date_idx" ON "JobberEft"("storeId", "draftDate");

CREATE TABLE IF NOT EXISTS "JobberEftLine" (
  id        text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "eftId"   text NOT NULL REFERENCES "JobberEft"(id) ON DELETE CASCADE,
  "fuelPurchaseId" text REFERENCES "FuelPurchase"(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '',
  amount    numeric(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "JobberEftLine_eft_idx" ON "JobberEftLine"("eftId");

-- =====================================================================
-- PHASE 2 — CENTRALIZED PRICE BOOK
-- =====================================================================

CREATE TABLE IF NOT EXISTS "Item" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  upc           text NOT NULL,
  description   text NOT NULL DEFAULT '',
  "departmentId" text REFERENCES "Department"(id) ON DELETE SET NULL,
  "unitCost"    numeric(12,4) NOT NULL DEFAULT 0,
  "retailPrice" numeric(12,2) NOT NULL DEFAULT 0,
  "packSize"    integer NOT NULL DEFAULT 1,
  taxable       boolean NOT NULL DEFAULT true,
  active        boolean NOT NULL DEFAULT true,
  "updatedAt"   timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("storeId", upc)
);
CREATE INDEX IF NOT EXISTS "Item_store_dept_idx" ON "Item"("storeId", "departmentId");

-- Every price change is kept. "Why is this ringing up at the old price"
-- is unanswerable without a history, and margin analysis needs to know
-- what the price was on the day something sold.
CREATE TABLE IF NOT EXISTS "PriceChange" (
  id          text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"   text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "itemId"    text NOT NULL REFERENCES "Item"(id) ON DELETE CASCADE,
  "oldPrice"  numeric(12,2),
  "newPrice"  numeric(12,2) NOT NULL,
  "oldCost"   numeric(12,4),
  "newCost"   numeric(12,4),
  reason      text NOT NULL DEFAULT '',       -- vendor_invoice | mass_update | manual
  "effectiveOn" text NOT NULL,
  "changedBy" text REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "PriceChange_item_idx" ON "PriceChange"("itemId");
CREATE INDEX IF NOT EXISTS "PriceChange_store_date_idx" ON "PriceChange"("storeId", "effectiveOn");

CREATE TABLE IF NOT EXISTS "VendorInvoice" (
  id          text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"   text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "vendorId"  text REFERENCES "Vendor"(id) ON DELETE SET NULL,
  "invoiceNo" text NOT NULL DEFAULT '',
  "invoiceDate" text NOT NULL,
  total       numeric(12,2) NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'pending',  -- pending | posted | disputed
  "sourceFormat" text NOT NULL DEFAULT 'manual',
  "rawPayload" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "VendorInvoice_store_date_idx" ON "VendorInvoice"("storeId", "invoiceDate");

CREATE TABLE IF NOT EXISTS "VendorInvoiceLine" (
  id          text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "invoiceId" text NOT NULL REFERENCES "VendorInvoice"(id) ON DELETE CASCADE,
  "itemId"    text REFERENCES "Item"(id) ON DELETE SET NULL,
  upc         text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  quantity    numeric(12,3) NOT NULL DEFAULT 0,
  "unitCost"  numeric(12,4) NOT NULL DEFAULT 0,
  extended    numeric(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "VendorInvoiceLine_invoice_idx" ON "VendorInvoiceLine"("invoiceId");

-- =====================================================================
-- PHASE 1 — INGESTION LEDGER
--
-- Every inbound payload is recorded whether or not it parsed. A silent
-- ingestion failure is the worst outcome here: the numbers look fine and
-- are simply missing a day.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "IngestEvent" (
  id           text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"    text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "connectionId" text REFERENCES "PosConnection"(id) ON DELETE SET NULL,
  source       text NOT NULL,                  -- oauth | xml | csv_ftp | manual
  "adapterId"  text,
  confidence   numeric(4,3),
  status       text NOT NULL,                  -- ok | rejected | failed
  "businessDate" text,
  "errorText"  text,
  "payloadBytes" integer NOT NULL DEFAULT 0,
  "receivedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IngestEvent_store_time_idx" ON "IngestEvent"("storeId", "receivedAt" DESC);
CREATE INDEX IF NOT EXISTS "IngestEvent_status_idx" ON "IngestEvent"("storeId", status);

-- OAuth credentials for cloud registers. Tokens are stored encrypted at
-- the application layer before they ever reach these columns — the column
-- names say so to keep that contract visible in the schema itself.
CREATE TABLE IF NOT EXISTS "PosOauthGrant" (
  id             text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"      text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  provider       text NOT NULL,                -- clover | toast | square | lightspeed
  "merchantRef"  text NOT NULL DEFAULT '',
  "accessTokenEnc"  text NOT NULL,
  "refreshTokenEnc" text,
  "expiresAt"    timestamptz,
  scopes         text NOT NULL DEFAULT '',
  "lastSyncAt"   timestamptz,
  "lastSyncStatus" text,
  revoked        boolean NOT NULL DEFAULT false,
  UNIQUE ("storeId", provider, "merchantRef")
);
CREATE INDEX IF NOT EXISTS "PosOauthGrant_store_idx" ON "PosOauthGrant"("storeId");

-- =====================================================================
-- PHASE 3 — LOTTERY VARIANCE
--
-- The Book/Reading lifecycle already exists and already tracks
-- pack-level serials (Book.packNumber, matched by barcode scan). What
-- was missing is persisting the comparison: expected sales from book
-- readings against what the register actually rang, per day, so shrinkage
-- is a recorded fact with a history rather than a number on a screen.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "LotteryVariance" (
  id             text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"      text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "businessDate" text NOT NULL,
  "shiftId"      text REFERENCES "Shift"(id) ON DELETE SET NULL,

  "expectedInstant" numeric(12,2) NOT NULL DEFAULT 0,  -- from ticket readings
  "posInstant"      numeric(12,2) NOT NULL DEFAULT 0,  -- from the register
  "expectedOnline"  numeric(12,2) NOT NULL DEFAULT 0,
  "posOnline"       numeric(12,2) NOT NULL DEFAULT 0,
  "instantVariance" numeric(12,2) NOT NULL DEFAULT 0,
  "onlineVariance"  numeric(12,2) NOT NULL DEFAULT 0,

  -- Small variances are normal (a book read a minute before a sale).
  -- Only a variance past the tolerance is worth a manager's attention.
  flagged   boolean NOT NULL DEFAULT false,
  tolerance numeric(12,2) NOT NULL DEFAULT 5.00,
  resolved  boolean NOT NULL DEFAULT false,
  "resolvedBy" text REFERENCES "User"(id) ON DELETE SET NULL,
  notes     text NOT NULL DEFAULT '',
  UNIQUE ("storeId", "businessDate", "shiftId")
);
CREATE INDEX IF NOT EXISTS "LotteryVariance_store_date_idx" ON "LotteryVariance"("storeId", "businessDate");
CREATE INDEX IF NOT EXISTS "LotteryVariance_flagged_idx" ON "LotteryVariance"("storeId", flagged) WHERE flagged;

-- Which physical register bin a book sits in. The existing schema tracks
-- COUNTER vs VENDING; this adds the specific slot, which is what makes a
-- variance attributable to one bin rather than the whole counter.
CREATE TABLE IF NOT EXISTS "RegisterBin" (
  id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"  text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  label      text NOT NULL,
  location   text NOT NULL DEFAULT 'counter',   -- counter | vending
  "slotNumber" integer,
  active     boolean NOT NULL DEFAULT true,
  UNIQUE ("storeId", label)
);

ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "binId" text REFERENCES "RegisterBin"(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "Book_bin_idx" ON "Book"("binId");

-- State invoice reconciliation. SettlementWeek already tracks whether a
-- week was settled; this records what the state actually billed, so the
-- store's own number can be proven against the invoice rather than
-- trusted.
CREATE TABLE IF NOT EXISTS "StateLotteryInvoice" (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "storeId"     text NOT NULL REFERENCES "Store"(id) ON DELETE CASCADE,
  "weekStart"   text NOT NULL,
  "weekEnd"     text NOT NULL,
  "invoiceNo"   text NOT NULL DEFAULT '',
  "stateInstantSales" numeric(12,2) NOT NULL DEFAULT 0,
  "stateOnlineSales"  numeric(12,2) NOT NULL DEFAULT 0,
  "stateCommission"   numeric(12,2) NOT NULL DEFAULT 0,
  "stateNetDue"       numeric(12,2) NOT NULL DEFAULT 0,
  "storeNetDue"       numeric(12,2) NOT NULL DEFAULT 0,
  variance            numeric(12,2) NOT NULL DEFAULT 0,
  reconciled          boolean NOT NULL DEFAULT false,
  "rawPayload"        text,
  UNIQUE ("storeId", "weekStart")
);
CREATE INDEX IF NOT EXISTS "StateLotteryInvoice_store_idx" ON "StateLotteryInvoice"("storeId", "weekStart");

-- Apply RLS to everything created above.
DO $$
DECLARE
  t text;
  new_tables text[] := ARRAY[
    'Cashier', 'Shift', 'SafeDrop', 'FuelTank', 'TankReading', 'FuelDelivery',
    'FuelVariance', 'Jobber', 'JobberEft', 'Item', 'PriceChange',
    'VendorInvoice', 'IngestEvent', 'PosOauthGrant', 'LotteryVariance',
    'RegisterBin', 'StateLotteryInvoice'
  ];
BEGIN
  FOREACH t IN ARRAY new_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING ("storeId" = current_tenant_id())
        WITH CHECK ("storeId" = current_tenant_id())
    $f$, t);
  END LOOP;
END $$;

-- =====================================================================
-- PHASE 4 — READ-ONLY SEMANTIC LAYER
--
-- Views, not table access, are what the assistant may read. Each carries
-- its tenant filter internally, so a generated query that forgets a WHERE
-- clause still cannot cross stores.
-- =====================================================================

CREATE OR REPLACE VIEW v_daily_performance AS
  SELECT
    s."storeId",
    s.date                         AS business_date,
    s."insideSales"                AS inside_sales,
    s."fuelSales"                  AS fuel_sales,
    s."salesTax"                   AS sales_tax,
    s."customerCount"              AS customer_count,
    COALESCE(p.purchase_cost, 0)   AS purchase_cost,
    COALESCE(e.expense_total, 0)   AS expense_total,
    s."insideSales" - COALESCE(p.purchase_cost, 0) AS gross_profit
  FROM "DailySale" s
  LEFT JOIN (
    SELECT pu."storeId", pu.date, SUM(pl.cost) AS purchase_cost
    FROM "Purchase" pu
    JOIN "PurchaseLine" pl ON pl."purchaseId" = pu.id
    GROUP BY pu."storeId", pu.date
  ) p ON p."storeId" = s."storeId" AND p.date = s.date
  LEFT JOIN (
    SELECT "storeId", date, SUM(amount) AS expense_total
    FROM "Expense" GROUP BY "storeId", date
  ) e ON e."storeId" = s."storeId" AND e.date = s.date
  WHERE s."storeId" = current_tenant_id();

CREATE OR REPLACE VIEW v_shift_variance AS
  SELECT
    sh."storeId",
    sh."businessDate" AS business_date,
    sh."shiftNumber"  AS shift_number,
    c.name            AS cashier_name,
    sh."expectedCash" AS expected_cash,
    sh."cashCounted"  AS cash_counted,
    sh."overShort"    AS over_short
  FROM "Shift" sh
  LEFT JOIN "Cashier" c ON c.id = sh."cashierId"
  WHERE sh."storeId" = current_tenant_id();

CREATE OR REPLACE VIEW v_lottery_variance AS
  SELECT
    "storeId",
    "businessDate"    AS business_date,
    "expectedInstant" AS expected_instant,
    "posInstant"      AS pos_instant,
    "instantVariance" AS instant_variance,
    flagged,
    resolved
  FROM "LotteryVariance"
  WHERE "storeId" = current_tenant_id();

COMMIT;
