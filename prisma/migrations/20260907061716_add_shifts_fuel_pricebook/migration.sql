-- CreateTable
CREATE TABLE "Cashier" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "posClerkId" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cashier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "shiftNumber" INTEGER NOT NULL DEFAULT 1,
    "cashierId" TEXT,
    "openingFloat" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "posCashSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cashCounted" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "safeDrops" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "payouts" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lotteryPaid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expectedCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overShort" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FuelTank" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "tankNumber" INTEGER NOT NULL,
    "grade" TEXT NOT NULL,
    "capacity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "FuelTank_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TankReading" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "tankId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "openGallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "deliveredGallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "soldGallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "actualGallons" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "variance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "TankReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "upc" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "departmentId" TEXT,
    "unitCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "retailPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "packSize" INTEGER NOT NULL DEFAULT 1,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceChange" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "oldPrice" DOUBLE PRECISION,
    "newPrice" DOUBLE PRECISION NOT NULL,
    "oldCost" DOUBLE PRECISION,
    "newCost" DOUBLE PRECISION,
    "reason" TEXT NOT NULL DEFAULT 'manual',
    "effectiveOn" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Cashier_storeId_idx" ON "Cashier"("storeId");

-- CreateIndex
CREATE INDEX "Shift_storeId_date_idx" ON "Shift"("storeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_storeId_date_shiftNumber_key" ON "Shift"("storeId", "date", "shiftNumber");

-- CreateIndex
CREATE INDEX "FuelTank_storeId_idx" ON "FuelTank"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "FuelTank_storeId_tankNumber_key" ON "FuelTank"("storeId", "tankNumber");

-- CreateIndex
CREATE INDEX "TankReading_storeId_date_idx" ON "TankReading"("storeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TankReading_storeId_tankId_date_key" ON "TankReading"("storeId", "tankId", "date");

-- CreateIndex
CREATE INDEX "Item_storeId_departmentId_idx" ON "Item"("storeId", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Item_storeId_upc_key" ON "Item"("storeId", "upc");

-- CreateIndex
CREATE INDEX "PriceChange_storeId_effectiveOn_idx" ON "PriceChange"("storeId", "effectiveOn");

-- CreateIndex
CREATE INDEX "PriceChange_itemId_idx" ON "PriceChange"("itemId");

-- AddForeignKey
ALTER TABLE "Cashier" ADD CONSTRAINT "Cashier_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "Cashier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FuelTank" ADD CONSTRAINT "FuelTank_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TankReading" ADD CONSTRAINT "TankReading_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TankReading" ADD CONSTRAINT "TankReading_tankId_fkey" FOREIGN KEY ("tankId") REFERENCES "FuelTank"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
