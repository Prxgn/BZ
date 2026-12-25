-- The rest of a till: discounts, returns, the drawer, held sales, shifts
-- and shortcut buttons.
--
-- The first cut of the register rang a sale and took the money. A real one
-- also gives ten percent off, takes a return, drops cash to the safe, parks
-- a sale while a customer fetches their wallet, and counts the drawer at
-- the end of a shift. Every column added here defaults to what a sale
-- already on file was: no discount, not a refund, no shift.

ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "refund" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "RegisterSale" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "RegisterSale" ADD COLUMN IF NOT EXISTS "shiftId" TEXT;
ALTER TABLE "RegisterSale" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT NOT NULL DEFAULT '';

-- NO_SALE had no amount. A drop, a pay out and a pay in are money moving.
ALTER TABLE "RegisterEvent" ADD COLUMN IF NOT EXISTS "amount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "RegisterEvent" ADD COLUMN IF NOT EXISTS "note" TEXT NOT NULL DEFAULT '';
ALTER TABLE "RegisterEvent" ADD COLUMN IF NOT EXISTS "shiftId" TEXT;

-- An item with a button of its own on the register.
ALTER TABLE "Item" ADD COLUMN IF NOT EXISTS "quickKey" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "RegisterHold" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "cashier" TEXT NOT NULL DEFAULT '',
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "lines" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RegisterHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegisterHold_storeId_idx" ON "RegisterHold"("storeId");

CREATE TABLE IF NOT EXISTS "RegisterShift" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "cashier" TEXT NOT NULL DEFAULT '',
  "openingCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "expectedCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "countedCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "counts" JSONB,
  CONSTRAINT "RegisterShift_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegisterShift_storeId_userId_closedAt_idx" ON "RegisterShift"("storeId", "userId", "closedAt");
CREATE INDEX IF NOT EXISTS "RegisterShift_storeId_date_idx" ON "RegisterShift"("storeId", "date");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterHold_storeId_fkey') THEN
    ALTER TABLE "RegisterHold" ADD CONSTRAINT "RegisterHold_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RegisterShift_storeId_fkey') THEN
    ALTER TABLE "RegisterShift" ADD CONSTRAINT "RegisterShift_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
