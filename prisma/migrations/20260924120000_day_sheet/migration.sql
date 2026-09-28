-- The daily close-out sheet.
--
-- Every line on it is store-defined. One store's sheet lists Fountain/Coffee
-- and Kratom; another lists Car Wash and Propane; the money lines are named
-- after whichever loyalty scheme and card processor that store happens to
-- use. Hard-coding any of them would fit exactly one store, so they are rows.
--
-- Guarded so this file is correct against the live database or a new one.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DaySheetSection') THEN
    CREATE TYPE "DaySheetSection" AS ENUM ('SALES', 'MONEY_IN', 'PAYOUT', 'OTHER_INCOME');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "DaySheetLine" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "section" "DaySheetSection" NOT NULL,
    "name" TEXT NOT NULL,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "negative" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "DaySheetLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DaySheetEntry" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "DaySheetEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DaySheet" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "totalizerBegin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalizerEnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "voids" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "customerCount" INTEGER NOT NULL DEFAULT 0,
    "openingMoney" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "closingMoney" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "DaySheet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DaySheetLine_storeId_section_idx" ON "DaySheetLine"("storeId", "section");
CREATE INDEX IF NOT EXISTS "DaySheetEntry_storeId_date_idx" ON "DaySheetEntry"("storeId", "date");
CREATE UNIQUE INDEX IF NOT EXISTS "DaySheetEntry_lineId_date_key" ON "DaySheetEntry"("lineId", "date");
CREATE INDEX IF NOT EXISTS "DaySheet_storeId_idx" ON "DaySheet"("storeId");
CREATE UNIQUE INDEX IF NOT EXISTS "DaySheet_storeId_date_key" ON "DaySheet"("storeId", "date");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DaySheetLine_storeId_fkey') THEN
    ALTER TABLE "DaySheetLine" ADD CONSTRAINT "DaySheetLine_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DaySheetEntry_lineId_fkey') THEN
    ALTER TABLE "DaySheetEntry" ADD CONSTRAINT "DaySheetEntry_lineId_fkey"
      FOREIGN KEY ("lineId") REFERENCES "DaySheetLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DaySheet_storeId_fkey') THEN
    ALTER TABLE "DaySheet" ADD CONSTRAINT "DaySheet_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
