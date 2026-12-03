-- The manager's PIN, hashed the same way a password is.
ALTER TABLE "Store" ADD COLUMN "managerPinHash" TEXT;

-- Taking a book out of the system keeps the row instead of deleting it.
ALTER TABLE "Book" ADD COLUMN "removedAt" TIMESTAMP(3);
ALTER TABLE "Book" ADD COLUMN "removedOn" TEXT;
ALTER TABLE "Book" ADD COLUMN "removedBy" TEXT;
ALTER TABLE "Book" ADD COLUMN "removedReason" TEXT;

-- Every read of a store's books now asks for the ones still in the system,
-- which is the hot path on every single page load.
CREATE INDEX "Book_storeId_removedAt_idx" ON "Book"("storeId", "removedAt");
