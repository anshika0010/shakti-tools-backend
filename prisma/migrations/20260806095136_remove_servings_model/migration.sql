/*
  Warnings:

  - You are about to drop the column `flavours` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the `ProductServing` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "ProductServing" DROP CONSTRAINT "ProductServing_productId_fkey";

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "flavours";

-- DropTable
DROP TABLE "ProductServing";
