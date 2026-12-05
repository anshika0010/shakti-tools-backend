// routes/paymentRoutes.js
import express from "express";
const router = express.Router();

import {
  createRazorpayOrder,
  verifyPaymentAndPlaceOrder,
  razorpayWebhook,
  syncOrderStatus,
  syncAllPendingOrders,
   buyNow,
} from "../controllers/paymentController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

router.use(protect);

router.post("/create-order", createRazorpayOrder);
router.post("/buy-now", buyNow);
router.post("/verify", verifyPaymentAndPlaceOrder);
router.post("/sync/:orderId", admin, syncOrderStatus);
router.post("/sync-all-pending", admin, syncAllPendingOrders); 

export default router;