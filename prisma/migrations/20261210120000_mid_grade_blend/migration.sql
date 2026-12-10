-- Mid grade is regular and premium mixed at the pump, and the recipe is the
-- store's, not a constant. Default is the 87/89/93 blend.
ALTER TABLE "Store" ADD COLUMN "midPremiumShare" DOUBLE PRECISION NOT NULL DEFAULT 0.333333;
