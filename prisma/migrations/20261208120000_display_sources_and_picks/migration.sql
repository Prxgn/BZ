-- A board can advertise what is still in the safe, not only what is out.
ALTER TABLE "LotteryDisplay" ADD COLUMN "includeSafe" BOOLEAN NOT NULL DEFAULT false;

-- And a store can pick exactly which books go up, rather than all of them.
ALTER TABLE "LotteryDisplay" ADD COLUMN "pickedBooks" TEXT;
