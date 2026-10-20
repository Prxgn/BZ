-- A department's expected margin, so retail fills in from cost. Margin on
-- retail, not markup on cost: $299.98 at 30% is a $428.54 shelf price.
ALTER TABLE "Department" ADD COLUMN "margin" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- An invoice is routinely part cash and part check, so how it was settled is
-- four figures rather than one choice.
ALTER TABLE "Purchase"
  ADD COLUMN "dueDate"   TEXT,
  ADD COLUMN "paidCash"  DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "paidCard"  DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "paidCheck" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "checkNo"   TEXT NOT NULL DEFAULT '',
  ADD COLUMN "paidEft"   DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "eftDate"   TEXT;
