-- The register: sales rung in the app itself.
--
-- Until now the app only ever heard about sales second-hand — keyed off a
-- terminal report, or imported from somebody else's register. These tables
-- are a sale as it happens: what was rung, how it was paid, who rang it.
--
-- Every table carries storeId and every unique leads with it. Money is
-- kept as dollars to two places, like everywhere else in this schema; the
-- arithmetic that produces it is done in whole cents (lib/register/cart).

CREATE TABLE IF NOT EXISTS "RegisterSale" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "userId" TEXT,
  "cashier" TEXT NOT NULL DEFAULT '',
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "tax" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'DONE',
  "ageChecked" BOOLEAN NOT NULL DEFAULT false,
  "voidedAt" TIMESTAMP(3),
  "voidedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RegisterSale_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RegisterSale_storeId_date_number_key" ON "RegisterSale"("storeId", "date", "number");
CREATE INDEX IF NOT EXISTS "RegisterSale_storeId_date_idx" ON "RegisterSale"("storeId", "date");

CREATE TABLE IF NOT EXISTS "RegisterSaleLine" (
  "id" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "departmentId" TEXT,
  "itemId" TEXT,
  "description" TEXT NOT NULL DEFAULT '',
  "upc" TEXT NOT NULL DEFAULT '',
  "qty" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "unitPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "taxClass" TEXT NOT NULL DEFAULT 'STANDARD',
  CONSTRAINT "RegisterSaleLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegisterSaleLine_saleId_idx" ON "RegisterSaleLine"("saleId");
CREATE INDEX IF NOT EXISTS "RegisterSaleLine_storeId_departmentId_idx" ON "RegisterSaleLine"("storeId", "departmentId");

CREATE TABLE IF NOT EXISTS "RegisterTender" (
  "id" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "tendered" DOUBLE PRECISION NOT NULL DEFAULT 0,
  CONSTRAINT "RegisterTender_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegisterTender_saleId_idx" ON "RegisterTender"("saleId");

CREATE TABLE IF NOT EXISTS "RegisterEvent" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "userId" TEXT,
  "cashier" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RegisterEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegisterEvent_storeId_date_idx" ON "RegisterEvent"("storeId", "date");

-- Foreign keys, each added only if it is not there, so this file can be
-- applied twice like every other migration here.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterSale_storeId_fkey') THEN
    ALTER TABLE "RegisterSale" ADD CONSTRAINT "RegisterSale_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterSaleLine_saleId_fkey') THEN
    ALTER TABLE "RegisterSaleLine" ADD CONSTRAINT "RegisterSaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "RegisterSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterTender_saleId_fkey') THEN
    ALTER TABLE "RegisterTender" ADD CONSTRAINT "RegisterTender_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "RegisterSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterEvent_storeId_fkey') THEN
    ALTER TABLE "RegisterEvent" ADD CONSTRAINT "RegisterEvent_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
