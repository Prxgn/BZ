-- A sales line on the close-out can be one of the store's departments, so
-- that the tax class picked in Setup is the one the day is taxed by.
ALTER TABLE "DaySheetLine" ADD COLUMN IF NOT EXISTS "departmentId" TEXT;

-- The register's own sales tax figure, when somebody types it over ours.
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "salesTaxOverride" DOUBLE PRECISION;

-- A department is on a store's sheet once.
CREATE UNIQUE INDEX IF NOT EXISTS "DaySheetLine_storeId_departmentId_key"
  ON "DaySheetLine"("storeId", "departmentId");

-- Deleting a department that a line stands on would quietly change what tax
-- past days owed, so it is refused. NO ACTION rather than RESTRICT, which
-- would also refuse to delete a whole store.
ALTER TABLE "DaySheetLine" DROP CONSTRAINT IF EXISTS "DaySheetLine_departmentId_fkey";
ALTER TABLE "DaySheetLine" ADD CONSTRAINT "DaySheetLine_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
