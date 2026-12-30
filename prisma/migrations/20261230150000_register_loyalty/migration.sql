-- Loyalty: points for regular customers.
--
-- A store's plan (how points are earned and what they are worth), the
-- customers who have joined, by phone number, and every point earned,
-- spent or adjusted.
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases. A store with no plan row has no loyalty, which
-- is every store until its owner turns it on.

CREATE TABLE IF NOT EXISTS "LoyaltyPlan" (
  "storeId" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "pointsPerDollar" INTEGER NOT NULL DEFAULT 1,
  "rewardPoints" INTEGER NOT NULL DEFAULT 100,
  "rewardCents" INTEGER NOT NULL DEFAULT 100,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyPlan_pkey" PRIMARY KEY ("storeId")
);

CREATE TABLE IF NOT EXISTS "LoyaltyMember" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyMember_pkey" PRIMARY KEY ("id")
);
-- A phone number is one customer in one store: two stores may each have it.
CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyMember_storeId_phone_key" ON "LoyaltyMember"("storeId", "phone");

-- Every point earned, spent or adjusted. Never deleted: one taken back
-- is stamped voided and stays, like a voided sale. Points are signed:
-- earned is positive, spent is negative.
CREATE TABLE IF NOT EXISTS "LoyaltyEntry" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "memberId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "points" INTEGER NOT NULL DEFAULT 0,
  "saleId" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "userId" TEXT,
  "cashier" TEXT NOT NULL DEFAULT '',
  "voidedAt" TIMESTAMP(3),
  "voidedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LoyaltyEntry_storeId_memberId_createdAt_idx" ON "LoyaltyEntry"("storeId", "memberId", "createdAt");
CREATE INDEX IF NOT EXISTS "LoyaltyEntry_storeId_date_idx" ON "LoyaltyEntry"("storeId", "date");
-- One sale earns once and spends once: a sale sent twice must not do either twice.
CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyEntry_storeId_saleId_kind_key" ON "LoyaltyEntry"("storeId", "saleId", "kind");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyPlan_storeId_fkey') THEN
    ALTER TABLE "LoyaltyPlan" ADD CONSTRAINT "LoyaltyPlan_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyMember_storeId_fkey') THEN
    ALTER TABLE "LoyaltyMember" ADD CONSTRAINT "LoyaltyMember_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyEntry_storeId_fkey') THEN
    ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyEntry_memberId_fkey') THEN
    ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
