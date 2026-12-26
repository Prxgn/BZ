-- Deals at the register: "2 for $5", "buy 2 get 1 free".
--
-- Two new tables hold the deals and what each one is on. Three new
-- columns say what a deal took off a sale that has already been rung, kept
-- apart from the discount a cashier gave. Every column defaults to what a
-- sale already on file was: no deal.

CREATE TABLE IF NOT EXISTS "Deal" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "kind" TEXT NOT NULL DEFAULT 'PRICE',
  "buyQty" INTEGER NOT NULL DEFAULT 2,
  "price" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "getQty" INTEGER NOT NULL DEFAULT 1,
  "percentOff" INTEGER NOT NULL DEFAULT 100,
  "startDate" TEXT NOT NULL DEFAULT '',
  "endDate" TEXT NOT NULL DEFAULT '',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Deal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Deal_storeId_idx" ON "Deal"("storeId");

CREATE TABLE IF NOT EXISTS "DealItem" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  CONSTRAINT "DealItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DealItem_storeId_dealId_itemId_key" ON "DealItem"("storeId", "dealId", "itemId");
CREATE INDEX IF NOT EXISTS "DealItem_storeId_itemId_idx" ON "DealItem"("storeId", "itemId");

ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "dealDiscount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "RegisterSaleLine" ADD COLUMN IF NOT EXISTS "dealName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "RegisterSale" ADD COLUMN IF NOT EXISTS "dealDiscount" DOUBLE PRECISION NOT NULL DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Deal_storeId_fkey') THEN
    ALTER TABLE "Deal" ADD CONSTRAINT "Deal_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DealItem_dealId_fkey') THEN
    ALTER TABLE "DealItem" ADD CONSTRAINT "DealItem_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DealItem_itemId_fkey') THEN
    ALTER TABLE "DealItem" ADD CONSTRAINT "DealItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
