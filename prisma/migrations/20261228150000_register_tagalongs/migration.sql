-- Tag-alongs: a charge (a bottle deposit, a bag fee) that rings with an
-- item every time it is sold.
--
-- Additive only, and written to be run twice: two nullable-or-defaulted
-- columns, one index, one foreign key. Nothing that is there is changed.
-- Adding a column with a constant default does not rewrite the table.

-- Which charge rings with this item. The charge is itself an item of the
-- same store; that it is the same store is proved in code, since a
-- foreign key cannot say it.
ALTER TABLE "Item" ADD COLUMN IF NOT EXISTS "tagAlongId" TEXT;

-- A line that was put on a sale by its item rather than rung, so a
-- return can tell a deposit that rode along from one rung by hand.
ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "tagAlong" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Item_storeId_tagAlongId_idx" ON "Item"("storeId", "tagAlongId");

-- Removing the charge from the price book takes it off the items that
-- carried it, rather than refusing or removing them.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Item_tagAlongId_fkey') THEN
    ALTER TABLE "Item" ADD CONSTRAINT "Item_tagAlongId_fkey" FOREIGN KEY ("tagAlongId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
