-- Velocity -> Shiprocket. Sirf naye columns (additive) — purana deployed backend bhi chalta rahe.
-- shiprocketOrderId / shiprocketShipmentId Prisma mein @map se purane
-- "velocityOrderId" / "velocityShipmentId" columns use karte hain.

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "courierId" INTEGER,
ADD COLUMN "shippingCharge" DECIMAL(65,30),
ADD COLUMN "manifestUrl" TEXT,
ADD COLUMN "invoiceUrl" TEXT,
ADD COLUMN "pickupScheduledAt" TIMESTAMP(3),
ADD COLUMN "pickupTokenNumber" TEXT,
ADD COLUMN "trackingUrl" TEXT,
ADD COLUMN "expectedDeliveryAt" TIMESTAMP(3),
ADD COLUMN "shipmentError" TEXT;

-- CreateIndex
CREATE INDEX "Order_awbCode_idx" ON "Order"("awbCode");
