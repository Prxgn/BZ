-- The lottery figure, typed. A close-out that cannot be finished because
-- one figure will not load is a close-out that gets done on paper instead.
ALTER TABLE "DaySheet" ADD COLUMN "lotteryOverride" DOUBLE PRECISION;
