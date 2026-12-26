-- Price levels: a second price list for some customers (wholesale, staff).
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases.

CREATE TABLE IF NOT EXISTS "PriceLevel" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "clerkOk" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PriceLevel_pkey" PRIMARY KEY ("id")
);
-- A level's name is the store's own: two stores may each have a "Wholesale".
CREATE UNIQUE INDEX IF NOT EXISTS "PriceLevel_storeId_name_key" ON "PriceLevel"("storeId", "name");

-- What one item costs on one level. One row per item per level.
CREATE TABLE IF NOT EXISTS "ItemLevelPrice" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "levelId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "price" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "updatedBy" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ItemLevelPrice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ItemLevelPrice_storeId_levelId_itemId_key" ON "ItemLevelPrice"("storeId", "levelId", "itemId");
CREATE INDEX IF NOT EXISTS "ItemLevelPrice_storeId_itemId_idx" ON "ItemLevelPrice"("storeId", "itemId");

-- The level a sale was rung on, by name, as it was called then; and what
-- a line would have cost off it. Both empty on every sale already made.
ALTER TABLE "RegisterSale" ADD COLUMN IF NOT EXISTS "priceLevel" TEXT NOT NULL DEFAULT '';
ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "shelfPrice" DOUBLE PRECISION;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PriceLevel_storeId_fkey') THEN
    ALTER TABLE "PriceLevel" ADD CONSTRAINT "PriceLevel_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ItemLevelPrice_storeId_fkey') THEN
    ALTER TABLE "ItemLevelPrice" ADD CONSTRAINT "ItemLevelPrice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ItemLevelPrice_levelId_fkey') THEN
    ALTER TABLE "ItemLevelPrice" ADD CONSTRAINT "ItemLevelPrice_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "PriceLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ItemLevelPrice_itemId_fkey') THEN
    ALTER TABLE "ItemLevelPrice" ADD CONSTRAINT "ItemLevelPrice_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
