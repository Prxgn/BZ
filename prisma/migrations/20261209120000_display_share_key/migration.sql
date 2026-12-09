-- A secret in the URL, so a television can show a board without signing in.
ALTER TABLE "LotteryDisplay" ADD COLUMN "shareKey" TEXT;
CREATE UNIQUE INDEX "LotteryDisplay_shareKey_key" ON "LotteryDisplay"("shareKey");
