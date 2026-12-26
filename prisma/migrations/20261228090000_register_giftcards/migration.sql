-- Gift cards: money a customer has paid the store and not spent yet.
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases.

CREATE TABLE IF NOT EXISTS "GiftCard" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GiftCard_pkey" PRIMARY KEY ("id")
);
-- A card's number is the store's own: two stores may print the same one.
CREATE UNIQUE INDEX IF NOT EXISTS "GiftCard_storeId_code_key" ON "GiftCard"("storeId", "code");

-- What was put on a card and what was spent from it. Never deleted: one
-- taken back is stamped voided and stays, like a voided sale.
CREATE TABLE IF NOT EXISTS "GiftCardEntry" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "cardId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "saleId" TEXT,
  "tender" TEXT NOT NULL DEFAULT '',
  "userId" TEXT,
  "cashier" TEXT NOT NULL DEFAULT '',
  "shiftId" TEXT,
  "voidedAt" TIMESTAMP(3),
  "voidedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GiftCardEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GiftCardEntry_storeId_cardId_createdAt_idx" ON "GiftCardEntry"("storeId", "cardId", "createdAt");
CREATE INDEX IF NOT EXISTS "GiftCardEntry_storeId_date_idx" ON "GiftCardEntry"("storeId", "date");
CREATE INDEX IF NOT EXISTS "GiftCardEntry_storeId_shiftId_idx" ON "GiftCardEntry"("storeId", "shiftId");
-- One sale spends one card once: a sale sent twice must not be spent twice.
CREATE UNIQUE INDEX IF NOT EXISTS "GiftCardEntry_storeId_saleId_key" ON "GiftCardEntry"("storeId", "saleId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GiftCard_storeId_fkey') THEN
    ALTER TABLE "GiftCard" ADD CONSTRAINT "GiftCard_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GiftCardEntry_storeId_fkey') THEN
    ALTER TABLE "GiftCardEntry" ADD CONSTRAINT "GiftCardEntry_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GiftCardEntry_cardId_fkey') THEN
    ALTER TABLE "GiftCardEntry" ADD CONSTRAINT "GiftCardEntry_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "GiftCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
