-- A tanker drops more than one product and the bill of lading prices each
-- separately. Without a grade on the line a delivery can say what the load
-- cost but never what a gallon of regular cost.
ALTER TABLE "FuelPurchase"
  ADD COLUMN "vendorId"      TEXT,
  ADD COLUMN "deliveredAt"   TEXT NOT NULL DEFAULT '',
  ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "paymentDate"   TEXT,
  ADD COLUMN "paymentAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE "FuelPurchase"
  ADD CONSTRAINT "FuelPurchase_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "FuelPurchaseLine" (
  "id"           TEXT NOT NULL,
  "purchaseId"   TEXT NOT NULL,
  "grade"        TEXT NOT NULL,
  "grossGallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "netGallons"   DOUBLE PRECISION NOT NULL DEFAULT 0,
  "amount"       DOUBLE PRECISION NOT NULL DEFAULT 0,
  "taxFreight"   DOUBLE PRECISION NOT NULL DEFAULT 0,
  CONSTRAINT "FuelPurchaseLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FuelPurchaseLine_purchaseId_idx" ON "FuelPurchaseLine"("purchaseId");

ALTER TABLE "FuelPurchaseLine"
  ADD CONSTRAINT "FuelPurchaseLine_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "FuelPurchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
