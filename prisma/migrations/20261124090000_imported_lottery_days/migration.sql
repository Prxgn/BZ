-- A lottery day brought over from another back-office app. Instant sales are
-- derived from book readings here, which cannot work for a day that was run
-- elsewhere, so an imported day carries its own figure and is shown as given.
ALTER TABLE "DailyReport" ADD COLUMN "instantImported" DOUBLE PRECISION;
ALTER TABLE "DailyReport" ADD COLUMN "importedAt" TIMESTAMP(3);
ALTER TABLE "DailyReport" ADD COLUMN "importedFrom" TEXT;
