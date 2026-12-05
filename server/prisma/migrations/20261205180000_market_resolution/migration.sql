-- AlterTable
ALTER TABLE "MarketOption" ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PredictionMarket" ADD COLUMN     "declaredById" TEXT,
ADD COLUMN     "settlesAt" TIMESTAMP(3),
ADD COLUMN     "voteEndsAt" TIMESTAMP(3);

