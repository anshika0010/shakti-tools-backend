-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "hsnCode" TEXT,
ADD COLUMN     "taxRate" DECIMAL(65,30) NOT NULL DEFAULT 0;
