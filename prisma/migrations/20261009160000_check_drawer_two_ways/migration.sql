-- The check drawer holds checks, not cash: cashing one puts a check in,
-- banking them takes checks out. With only one direction recorded the
-- balance could only ever fall, which drove a real store's drawer to
-- minus six thousand dollars in two days.
ALTER TABLE "DaySheet"
  ADD COLUMN "checksIn"     DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "checksBanked" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- What was already entered was checks cashed for customers: every row
-- carrying a figure also carries a fee earned on it, which is something you
-- collect when you cash a check, not when you deposit one.
UPDATE "DaySheet" SET "checksIn" = "checksToday" WHERE "checksToday" <> 0;
