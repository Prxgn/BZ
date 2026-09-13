-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'CLERK');

-- CreateEnum
CREATE TYPE "LotteryState" AS ENUM ('FL', 'GA', 'PA', 'OTHER');

-- CreateEnum
CREATE TYPE "BookStatus" AS ENUM ('SAFE', 'COUNTER', 'SOLD', 'RETURNED');

-- CreateEnum
CREATE TYPE "ReturnType" AS ENUM ('FULL', 'PARTIAL');

-- CreateTable
CREATE TABLE "Store" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "legalEntity" TEXT NOT NULL DEFAULT '',
    "lotteryState" "LotteryState" NOT NULL DEFAULT 'OTHER',
    "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 0.05,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OWNER',
    "storeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Game" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "gameNumber" TEXT NOT NULL,
    "gameName" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "ticketCount" INTEGER NOT NULL,

    CONSTRAINT "Game_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Book" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "bookNumber" TEXT NOT NULL,
    "gameNumber" TEXT NOT NULL DEFAULT '',
    "packNumber" TEXT NOT NULL DEFAULT '',
    "gameName" TEXT NOT NULL DEFAULT '',
    "price" DOUBLE PRECISION NOT NULL,
    "ticketCount" INTEGER NOT NULL,
    "totalValue" DOUBLE PRECISION NOT NULL,
    "status" "BookStatus" NOT NULL DEFAULT 'SAFE',
    "dateReceived" TEXT NOT NULL,
    "dateActivated" TEXT,
    "dateSoldOut" TEXT,
    "dateReturned" TEXT,
    "activationStart" INTEGER NOT NULL DEFAULT 0,
    "returnValue" DOUBLE PRECISION,
    "returnType" "ReturnType",
    "settled" BOOLEAN NOT NULL DEFAULT false,
    "dateSettled" TEXT,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "lastReconciledDate" TEXT,

    CONSTRAINT "Book_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reading" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "endCount" INTEGER NOT NULL,

    CONSTRAINT "Reading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReport" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "grossSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancels" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paysOnline" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "couponCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discounts" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paysInstant" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "beginOverride" DOUBLE PRECISION,
    "receivedReported" INTEGER,
    "activatedReported" INTEGER,
    "fullReturnReported" INTEGER,
    "partialReturnReported" INTEGER,
    "dayStarted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "DailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementAdjustment" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "settled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettlementAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementWeek" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "settled" BOOLEAN NOT NULL DEFAULT false,
    "dateSettled" TEXT,

    CONSTRAINT "SettlementWeek_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Game_storeId_gameNumber_key" ON "Game"("storeId", "gameNumber");

-- CreateIndex
CREATE INDEX "Book_storeId_status_idx" ON "Book"("storeId", "status");

-- CreateIndex
CREATE INDEX "Book_storeId_packNumber_idx" ON "Book"("storeId", "packNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Book_storeId_bookNumber_key" ON "Book"("storeId", "bookNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Reading_bookId_date_key" ON "Reading"("bookId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_storeId_date_key" ON "DailyReport"("storeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "SettlementWeek_storeId_weekStart_key" ON "SettlementWeek"("storeId", "weekStart");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reading" ADD CONSTRAINT "Reading_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementAdjustment" ADD CONSTRAINT "SettlementAdjustment_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementWeek" ADD CONSTRAINT "SettlementWeek_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
