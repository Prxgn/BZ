-- Counting the safe and the coin tray by denomination is a thing some
-- stores do daily and most never do. Off unless asked for.
ALTER TABLE "Store" ADD COLUMN "sheetExtras" TEXT;
