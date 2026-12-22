-- AlterTable
ALTER TABLE "Order" ADD COLUMN "paymentUpdatedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Order_paymentUpdatedAt_idx" ON "Order"("paymentUpdatedAt");
