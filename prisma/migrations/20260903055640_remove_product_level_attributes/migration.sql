/*
  Warnings:

  - You are about to drop the column `productId` on the `ProductAttribute` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "ProductAttribute" DROP CONSTRAINT "ProductAttribute_productId_fkey";

-- AlterTable
ALTER TABLE "ProductAttribute" DROP COLUMN "productId";
