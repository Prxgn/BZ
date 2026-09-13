-- CreateTable
CREATE TABLE "Jobber" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Jobber_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobberEft" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "jobberId" TEXT,
    "draftDate" TEXT NOT NULL,
    "refNumber" TEXT NOT NULL DEFAULT '',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "creditsApplied" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reconciled" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobberEft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobberEftLine" (
    "id" TEXT NOT NULL,
    "eftId" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "JobberEftLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorInvoice" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "vendorId" TEXT,
    "invoiceNo" TEXT NOT NULL DEFAULT '',
    "invoiceDate" TEXT NOT NULL,
    "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "sourceFormat" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "itemId" TEXT,
    "upc" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "extended" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "costChanged" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "VendorInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosOauthGrant" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "merchantRef" TEXT NOT NULL DEFAULT '',
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT,
    "expiresAt" TIMESTAMP(3),
    "scopes" TEXT NOT NULL DEFAULT '',
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncStatus" TEXT,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosOauthGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Jobber_storeId_idx" ON "Jobber"("storeId");

-- CreateIndex
CREATE INDEX "JobberEft_storeId_draftDate_idx" ON "JobberEft"("storeId", "draftDate");

-- CreateIndex
CREATE INDEX "JobberEftLine_eftId_idx" ON "JobberEftLine"("eftId");

-- CreateIndex
CREATE INDEX "VendorInvoice_storeId_invoiceDate_idx" ON "VendorInvoice"("storeId", "invoiceDate");

-- CreateIndex
CREATE INDEX "VendorInvoiceLine_invoiceId_idx" ON "VendorInvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "PosOauthGrant_storeId_idx" ON "PosOauthGrant"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "PosOauthGrant_storeId_provider_merchantRef_key" ON "PosOauthGrant"("storeId", "provider", "merchantRef");

-- AddForeignKey
ALTER TABLE "Jobber" ADD CONSTRAINT "Jobber_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobberEft" ADD CONSTRAINT "JobberEft_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobberEft" ADD CONSTRAINT "JobberEft_jobberId_fkey" FOREIGN KEY ("jobberId") REFERENCES "Jobber"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobberEftLine" ADD CONSTRAINT "JobberEftLine_eftId_fkey" FOREIGN KEY ("eftId") REFERENCES "JobberEft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoiceLine" ADD CONSTRAINT "VendorInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "VendorInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoiceLine" ADD CONSTRAINT "VendorInvoiceLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosOauthGrant" ADD CONSTRAINT "PosOauthGrant_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
