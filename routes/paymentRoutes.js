// routes/paymentRoutes.js — PayU
import express from "express";
const router = express.Router();

import {
  createPaymentOrder,
  buyNow,
  getPaymentStatus,
  retryPayment,
  syncOrderStatus,
  syncAllPendingOrders,
  getPaymentEvents,
} from "../controllers/paymentController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

router.use(protect);

router.post("/create-order", createPaymentOrder);
router.post("/buy-now", buyNow);
router.get("/status/:orderNumber", getPaymentStatus);
router.post("/retry/:orderNumber", retryPayment);
router.post("/sync/:orderId", admin, syncOrderStatus);
router.post("/sync-all-pending", admin, syncAllPendingOrders);
router.get("/admin/events", admin, getPaymentEvents);

export default router;
