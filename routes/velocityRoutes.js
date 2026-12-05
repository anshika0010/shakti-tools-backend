import express from "express";
const router = express.Router();

import {
  createWarehouse,
  checkServiceability,
  createShipment,
  cancelShipment,
  trackOrder,
  syncShipmentStatuses,
  getVelocityReport,
  trackOrderAdmin,
  syncOrderByAwb
} from "../controllers/velocityController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

// User — apna order track karein
router.get("/track/:id", protect, trackOrder);

// Admin — shipping operations
router.post("/warehouse", protect, admin, createWarehouse);
router.post("/serviceability", protect, admin, checkServiceability);
router.post("/shipment/:orderId", protect, admin, createShipment);
router.post("/cancel/:orderId", protect, admin, cancelShipment);
router.post("/sync-all", protect, admin, syncShipmentStatuses);
router.get("/report", protect, admin, getVelocityReport);
router.get("/track-admin/:id", protect, admin, trackOrderAdmin);
router.post("/sync-awb/:orderId", protect, admin, syncOrderByAwb);

export default router;