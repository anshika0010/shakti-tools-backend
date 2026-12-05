-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "awbCode" TEXT,
ADD COLUMN     "courierName" TEXT,
ADD COLUMN     "labelUrl" TEXT,
ADD COLUMN     "shipmentStatus" TEXT DEFAULT 'not_shipped',
ADD COLUMN     "velocityOrderId" TEXT,
ADD COLUMN     "velocityShipmentId" TEXT;
