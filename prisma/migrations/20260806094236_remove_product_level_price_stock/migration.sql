/*
  Warnings:

  - You are about to drop the column `discounted` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `price` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `stockQuantity` on the `Product` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Product" DROP COLUMN "discounted",
DROP COLUMN "price",
DROP COLUMN "stockQuantity";
