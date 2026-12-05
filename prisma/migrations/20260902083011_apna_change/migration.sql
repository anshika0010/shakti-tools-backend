/*
  Warnings:

  - You are about to drop the column `wide` on the `Product` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Product" DROP COLUMN "wide",
ADD COLUMN     "breadth" DECIMAL(65,30) NOT NULL DEFAULT 10;
