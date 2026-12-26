-- House accounts: a customer the store lets buy now and pay later.
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases.

CREATE TABLE IF NOT EXISTS "HouseAccount" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL DEFAULT '',
  "limit" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HouseAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "HouseAccount_storeId_name_key" ON "HouseAccount"("storeId", "name");

-- What was put on an account and what was paid off it. Never deleted:
-- one taken back is stamped voided and stays, like a voided sale.
CREATE TABLE IF NOT EXISTS "AccountEntry" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "saleId" TEXT,
  "tender" TEXT NOT NULL DEFAULT '',
  "userId" TEXT,
  "cashier" TEXT NOT NULL DEFAULT '',
  "shiftId" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "voidedAt" TIMESTAMP(3),
  "voidedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccountEntry_storeId_accountId_createdAt_idx" ON "AccountEntry"("storeId", "accountId", "createdAt");
CREATE INDEX IF NOT EXISTS "AccountEntry_storeId_date_idx" ON "AccountEntry"("storeId", "date");
CREATE INDEX IF NOT EXISTS "AccountEntry_storeId_shiftId_idx" ON "AccountEntry"("storeId", "shiftId");
-- One sale is on one account once: a sale sent twice must not be owed twice.
CREATE UNIQUE INDEX IF NOT EXISTS "AccountEntry_storeId_saleId_key" ON "AccountEntry"("storeId", "saleId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HouseAccount_storeId_fkey') THEN
    ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AccountEntry_storeId_fkey') THEN
    ALTER TABLE "AccountEntry" ADD CONSTRAINT "AccountEntry_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AccountEntry_accountId_fkey') THEN
    ALTER TABLE "AccountEntry" ADD CONSTRAINT "AccountEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "HouseAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
