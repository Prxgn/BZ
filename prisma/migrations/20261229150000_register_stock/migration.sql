-- Stock on hand: how many of an item the store has, worked out from its
-- last count, what has come in and gone out since, and what the register
-- has sold since.
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases.

-- One row per item the store keeps count of.
CREATE TABLE IF NOT EXISTS "StockItem" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "counted" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "countedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "countedBy" TEXT NOT NULL DEFAULT '',
  "lowAt" DOUBLE PRECISION,
  CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "StockItem_storeId_itemId_key" ON "StockItem"("storeId", "itemId");

-- A delivery put away, stock written off, or a count.
CREATE TABLE IF NOT EXISTS "StockMove" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "was" DOUBLE PRECISION,
  "reason" TEXT NOT NULL DEFAULT '',
  "by" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMove_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StockMove_storeId_itemId_createdAt_idx" ON "StockMove"("storeId", "itemId", "createdAt");

-- What has sold of one item since it was counted is asked of the sale
-- lines by item; they were only indexed by department.
CREATE INDEX IF NOT EXISTS "RegisterSaleLine_storeId_itemId_idx" ON "RegisterSaleLine"("storeId", "itemId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_storeId_fkey') THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_itemId_fkey') THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockMove_storeId_fkey') THEN
    ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockMove_itemId_fkey') THEN
    ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
