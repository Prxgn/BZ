-- The board's default background follows the app's own chrome colour rather
-- than a generic navy. Affects new boards only; anything already configured
-- keeps whatever its owner chose.
ALTER TABLE "LotteryDisplay" ALTER COLUMN "background" SET DEFAULT '#16243A';
