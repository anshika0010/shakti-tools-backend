-- CreateTable
CREATE TABLE "BlogFaq" (
    "id" SERIAL NOT NULL,
    "blogId" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BlogFaq_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "BlogFaq" ADD CONSTRAINT "BlogFaq_blogId_fkey" FOREIGN KEY ("blogId") REFERENCES "Blog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
