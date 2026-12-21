-- Razorpay -> PayU. Sirf naye columns (additive); purane razorpay columns data ke liye rehte hain.
ALTER TABLE "Order" ADD COLUMN "payuTxnId" TEXT,
ADD COLUMN "payuPaymentId" TEXT,
ADD COLUMN "payuRefundId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_payuTxnId_key" ON "Order"("payuTxnId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_payuPaymentId_key" ON "Order"("payuPaymentId");
