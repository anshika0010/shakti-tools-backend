-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN     "applicableBrands" JSONB,
ADD COLUMN     "applicableCategoryIds" JSONB,
ADD COLUMN     "applicableProductIds" JSONB;
