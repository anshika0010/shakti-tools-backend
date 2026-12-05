/*
  Warnings:

  - You are about to alter the column `discountValue` on the `Coupon` table. The data in that column could be lost. The data in that column will be cast from `DoublePrecision` to `Decimal(65,30)`.
  - You are about to alter the column `minCartValue` on the `Coupon` table. The data in that column could be lost. The data in that column will be cast from `DoublePrecision` to `Decimal(65,30)`.
  - You are about to alter the column `maxDiscount` on the `Coupon` table. The data in that column could be lost. The data in that column will be cast from `DoublePrecision` to `Decimal(65,30)`.
  - You are about to drop the column `flavour` on the `Wishlist` table. All the data in the column will be lost.
  - You are about to drop the column `size` on the `Wishlist` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Coupon" ALTER COLUMN "discountValue" SET DATA TYPE DECIMAL(65,30),
ALTER COLUMN "minCartValue" SET DATA TYPE DECIMAL(65,30),
ALTER COLUMN "maxDiscount" SET DATA TYPE DECIMAL(65,30);

-- AlterTable
ALTER TABLE "Wishlist" DROP COLUMN "flavour",
DROP COLUMN "size",
ADD COLUMN     "variantId" INTEGER;

-- AddForeignKey
ALTER TABLE "Wishlist" ADD CONSTRAINT "Wishlist_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
