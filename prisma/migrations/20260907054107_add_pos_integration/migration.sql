-- CreateTable
CREATE TABLE "PosDay" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "grossSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "customerCount" INTEGER,
    "lotteryOnline" DOUBLE PRECISION,
    "lotteryInstant" DOUBLE PRECISION,
    "lotteryPaidOut" DOUBLE PRECISION,
    "sourceAdapter" TEXT NOT NULL DEFAULT 'manual',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "rawPayload" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosDepartment" (
    "id" TEXT NOT NULL,
    "posDayId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "count" INTEGER,
    "taxable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PosDepartment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosFuel" (
    "id" TEXT NOT NULL,
    "posDayId" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "gallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pricePerGallon" DOUBLE PRECISION,

    CONSTRAINT "PosFuel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosTender" (
    "id" TEXT NOT NULL,
    "posDayId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "count" INTEGER,

    CONSTRAINT "PosTender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosConnection" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ingestToken" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "lastAdapter" TEXT,
    "lastStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PosDay_storeId_businessDate_idx" ON "PosDay"("storeId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "PosDay_storeId_businessDate_key" ON "PosDay"("storeId", "businessDate");

-- CreateIndex
CREATE INDEX "PosDepartment_posDayId_idx" ON "PosDepartment"("posDayId");

-- CreateIndex
CREATE INDEX "PosFuel_posDayId_idx" ON "PosFuel"("posDayId");

-- CreateIndex
CREATE INDEX "PosTender_posDayId_idx" ON "PosTender"("posDayId");

-- CreateIndex
CREATE UNIQUE INDEX "PosConnection_ingestToken_key" ON "PosConnection"("ingestToken");

-- CreateIndex
CREATE INDEX "PosConnection_storeId_idx" ON "PosConnection"("storeId");

-- AddForeignKey
ALTER TABLE "PosDay" ADD CONSTRAINT "PosDay_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosDepartment" ADD CONSTRAINT "PosDepartment_posDayId_fkey" FOREIGN KEY ("posDayId") REFERENCES "PosDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosFuel" ADD CONSTRAINT "PosFuel_posDayId_fkey" FOREIGN KEY ("posDayId") REFERENCES "PosDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTender" ADD CONSTRAINT "PosTender_posDayId_fkey" FOREIGN KEY ("posDayId") REFERENCES "PosDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosConnection" ADD CONSTRAINT "PosConnection_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
