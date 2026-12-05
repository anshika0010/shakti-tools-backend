/*
  Warnings:

  - A unique constraint covering the columns `[variantId,attributeId]` on the table `ProductAttribute` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `variantId` to the `ProductAttribute` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "ProductAttribute" DROP CONSTRAINT "ProductAttribute_productId_fkey";

-- DropIndex
DROP INDEX "ProductAttribute_productId_attributeId_key";

-- DropIndex
DROP INDEX "ProductAttribute_productId_idx";

-- AlterTable
ALTER TABLE "ProductAttribute" ADD COLUMN     "variantId" INTEGER NOT NULL,
ALTER COLUMN "productId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "ProductAttribute_variantId_idx" ON "ProductAttribute"("variantId");

-- CreateIndex
CREATE INDEX "ProductAttribute_attributeId_idx" ON "ProductAttribute"("attributeId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAttribute_variantId_attributeId_key" ON "ProductAttribute"("variantId", "attributeId");

-- CreateIndex
CREATE INDEX "ProductVariant_productId_idx" ON "ProductVariant"("productId");

-- AddForeignKey
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
