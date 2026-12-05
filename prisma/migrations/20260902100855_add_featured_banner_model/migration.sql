-- CreateTable
CREATE TABLE "FeaturedBanner" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "image" TEXT NOT NULL,
    "mobileImage" TEXT,
    "link" TEXT,
    "linkType" TEXT NOT NULL DEFAULT 'product',
    "buttonText" TEXT,
    "position" TEXT NOT NULL DEFAULT 'home',
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeaturedBanner_pkey" PRIMARY KEY ("id")
);
