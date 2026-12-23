-- Departments as the register prints them.
--
-- The close-out is keyed off a terminal report that lists departments by
-- number. Three things were missing to key it line for line: the number
-- itself, the fact that some of those departments (fuel, lottery) are
-- already counted from their own screens, and the paidout lines that
-- subtract.
--
-- Every default keeps today's behaviour: no number, counts toward the day,
-- adds rather than subtracts. Nothing changes for a store until somebody
-- sets one.

ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "code" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "countsToDay" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "negative" BOOLEAN NOT NULL DEFAULT false;
