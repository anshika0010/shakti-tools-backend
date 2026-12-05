-- AlterTable: add slug as nullable first so we can backfill existing rows
ALTER TABLE "Category" ADD COLUMN "slug" TEXT;

-- Backfill slug from name (lowercase, non-alphanumeric -> hyphen, trim hyphens)
UPDATE "Category"
SET "slug" = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'));

-- De-duplicate any collisions by appending the row id
UPDATE "Category" c
SET "slug" = c."slug" || '-' || c."id"
WHERE EXISTS (
  SELECT 1 FROM "Category" c2
  WHERE c2."slug" = c."slug" AND c2."id" < c."id"
);

-- Enforce NOT NULL + UNIQUE now that every row has a value
ALTER TABLE "Category" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
