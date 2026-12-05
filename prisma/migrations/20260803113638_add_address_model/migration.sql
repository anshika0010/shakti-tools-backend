/*
  Warnings:

  - You are about to drop the column `phone` on the `Address` table. All the data in the column will be lost.
  - You are about to drop the column `postalCode` on the `Address` table. All the data in the column will be lost.
  - Added the required column `mobile` to the `Address` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pincode` to the `Address` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Address" DROP COLUMN "phone",
DROP COLUMN "postalCode",
ADD COLUMN     "addressType" TEXT NOT NULL DEFAULT 'Home',
ADD COLUMN     "alternateMobile" TEXT,
ADD COLUMN     "landmark" TEXT,
ADD COLUMN     "mobile" TEXT NOT NULL,
ADD COLUMN     "pincode" TEXT NOT NULL;
