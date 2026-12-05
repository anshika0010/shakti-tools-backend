/*
  Warnings:

  - Added the required column `updatedAt` to the `User` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
-- Add lastLoginAt
ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

-- Add updatedAt as nullable first
ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3);

-- Fill existing users
UPDATE "User"
SET "updatedAt" = COALESCE("createdAt", CURRENT_TIMESTAMP)
WHERE "updatedAt" IS NULL;

-- Make updatedAt required
ALTER TABLE "User"
ALTER COLUMN "updatedAt" SET NOT NULL;

-- Match nullable fields in Prisma schema
ALTER TABLE "User"
ALTER COLUMN "name" DROP NOT NULL,
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "password" DROP NOT NULL;

-- Remove Firebase field
DROP INDEX IF EXISTS "User_firebaseUid_key";

ALTER TABLE "User"
DROP COLUMN IF EXISTS "firebaseUid";
