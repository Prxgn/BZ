-- The customer-facing digital lottery board.
--
-- Holds presentation only. Every figure the board shows — bin number, the
-- ticket it is up to, the price — is read from the books already in the
-- store's inventory, so the screen cannot disagree with the counter.
--
-- Guarded so this file is correct against the live database or a new one.

ALTER TABLE "Game" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;

CREATE TABLE IF NOT EXISTS "LotteryDisplay" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Lottery Board',
    "headerText" TEXT NOT NULL DEFAULT '',
    "background" TEXT NOT NULL DEFAULT '#10203a',
    "headerColor" TEXT NOT NULL DEFAULT '#ffffff',
    "tileTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "columns" INTEGER NOT NULL DEFAULT 7,
    "orientation" TEXT NOT NULL DEFAULT 'landscape',
    "includeVending" BOOLEAN NOT NULL DEFAULT false,
    "hideSoldOut" BOOLEAN NOT NULL DEFAULT true,
    "showPriceFilter" BOOLEAN NOT NULL DEFAULT true,
    "showEndNumbers" BOOLEAN NOT NULL DEFAULT true,
    "showBinNumbers" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LotteryDisplay_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LotteryDisplay_storeId_idx" ON "LotteryDisplay"("storeId");

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LotteryDisplay_storeId_fkey'
  ) THEN
    ALTER TABLE "LotteryDisplay"
      ADD CONSTRAINT "LotteryDisplay_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
