-- The register's time clock: employees clock in and out with a PIN.
--
-- Written to be run twice: these are applied by hand, to two databases.
-- Everything here is added; nothing existing is changed or read.

-- An employee is the back office's Cashier, with a PIN of their own.
-- Wrong tries are counted on the row so that a PIN cannot be guessed from
-- a till that is signed in: a counter in memory is forgotten whenever the
-- server starts another process, which is most of the time.
ALTER TABLE "Cashier" ADD COLUMN IF NOT EXISTS "pinHash" TEXT;
ALTER TABLE "Cashier" ADD COLUMN IF NOT EXISTS "pinFails" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Cashier" ADD COLUMN IF NOT EXISTS "pinLockedUntil" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "TimeEntry" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "cashierId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "clockIn" TIMESTAMP(3) NOT NULL,
  "clockOut" TIMESTAMP(3),
  "missed" BOOLEAN NOT NULL DEFAULT false,
  "breaks" JSONB NOT NULL DEFAULT '[]',
  "note" TEXT NOT NULL DEFAULT '',
  "editedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TimeEntry_storeId_date_idx" ON "TimeEntry"("storeId", "date");
CREATE INDEX IF NOT EXISTS "TimeEntry_storeId_cashierId_clockIn_idx" ON "TimeEntry"("storeId", "cashierId", "clockIn");

-- One person is clocked in once. Two tills pressing "Clock in" for the
-- same person in the same second would otherwise both be told yes, and
-- the timesheet would pay the shift twice. The database says no to the
-- second; a check in code cannot, because both read before either writes.
CREATE UNIQUE INDEX IF NOT EXISTS "TimeEntry_storeId_cashierId_open_key" ON "TimeEntry"("storeId", "cashierId") WHERE "clockOut" IS NULL AND "missed" = false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimeEntry_storeId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimeEntry_cashierId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "Cashier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
