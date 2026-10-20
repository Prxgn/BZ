-- Fuel sold on a day, by grade, keyed off the pump report. Without it the
-- close-out's "what came in" is short by the biggest number of the day.
CREATE TABLE "DaySheetFuel" (
  "id"      TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "date"    TEXT NOT NULL,
  "grade"   TEXT NOT NULL,
  "gallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "amount"  DOUBLE PRECISION NOT NULL DEFAULT 0,
  CONSTRAINT "DaySheetFuel_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DaySheetFuel_storeId_date_grade_key" ON "DaySheetFuel"("storeId", "date", "grade");
CREATE INDEX "DaySheetFuel_storeId_date_idx" ON "DaySheetFuel"("storeId", "date");

ALTER TABLE "DaySheetFuel"
  ADD CONSTRAINT "DaySheetFuel_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
