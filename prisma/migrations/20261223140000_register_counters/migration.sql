-- The register's own audit counters, off the terminal report.
--
-- Recorded, never reconciled: a void is a sale that did not happen and a
-- no-sale is a drawer that opened, so none of these belongs in either
-- column of the close-out. They are here because an owner reads them.
--
-- Every default is zero or blank, so no day already closed moves.

ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "noSaleCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "errorCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "errorAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "voidCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "safeDropCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "safeDropAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "registerCash" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "DaySheet" ADD COLUMN IF NOT EXISTS "reportNumber" TEXT NOT NULL DEFAULT '';
