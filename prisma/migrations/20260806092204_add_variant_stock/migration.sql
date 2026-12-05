-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "razorpayOrderId" TEXT,
ADD COLUMN     "razorpayPaymentId" TEXT;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "stockQuantity" INTEGER NOT NULL DEFAULT 0;
