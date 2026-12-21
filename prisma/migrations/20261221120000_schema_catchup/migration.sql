-- Thirteen columns that production has and the migration history does not.
--
-- They were added to the live database by hand, which worked, and left the
-- repository unable to rebuild the schema it serves. That only showed up
-- when a sandbox database was built from these files for the first time and
-- came up thirteen columns short — tax configuration, the learned
-- scan layouts, the vending machine counts. A migration history that cannot
-- reproduce production is not a history, and the day it matters is the day
-- somebody is restoring from it.
--
-- Written with IF NOT EXISTS so it is a no-op against the database that
-- already has them, and the whole point against one that does not.

ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "vendingMachine" INTEGER;

ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "taxClass" TEXT NOT NULL DEFAULT 'STANDARD';

ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "taxState" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "stateRateOverride" DOUBLE PRECISION;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "localRate" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "localFoodRate" DOUBLE PRECISION;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "taxIncludedInSales" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "vendingMachines" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "scanTotalDigits" INTEGER;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "scanGameDigits" INTEGER;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "scanPackDigits" INTEGER;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "scanTicketDigits" INTEGER;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "scanLayouts" TEXT;
