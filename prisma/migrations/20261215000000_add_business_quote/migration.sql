-- CreateTable
CREATE TABLE "BusinessQuote" (
    "id" SERIAL NOT NULL,
    "need" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "gstin" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessQuote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessQuote_status_idx" ON "BusinessQuote"("status");

-- CreateIndex
CREATE INDEX "BusinessQuote_createdAt_idx" ON "BusinessQuote"("createdAt");
