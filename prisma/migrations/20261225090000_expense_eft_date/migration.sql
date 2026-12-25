-- An EFT has a date it clears, which is not the date the expense was
-- incurred. Checks already had a number (kept in "reference"); EFTs had
-- nowhere for their date, so it went in notes or nowhere.
ALTER TABLE "Expense" ADD COLUMN IF NOT EXISTS "eftDate" TEXT;
