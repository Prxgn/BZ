-- "Started" was the only thing recorded, so a finished day looked exactly
-- like a day somebody opened and walked away from.
ALTER TABLE "DailyReport" ADD COLUMN "closedAt" TIMESTAMP(3);
