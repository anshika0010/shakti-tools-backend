import express from "express";

const router = express.Router();

import  {
  placeOrder,
  getMyOrders,
  getOrder,
  cancelOrder,
  getAllOrders,
  updateOrderStatus,
   searchOrders,
   getOrderWithTracking ,
  //  getOrderTimeline
} from "../controllers/orderController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

// User Routes
router.post("/", protect, placeOrder);

router.get("/", protect, getMyOrders);

router.get("/:id", protect, getOrder);

router.put("/:id/cancel", protect, cancelOrder);
// router.get("/:id/timeline", protect, getOrderTimeline);

// Admin Routes
router.get("/dashboard/all", protect, admin, getAllOrders);
router.put("/dashboard/:id/status", protect, admin, updateOrderStatus);
router.get("/dashboard/search", protect, admin, searchOrders); 
router.get("/dashboard/:id/full", protect, admin, getOrderWithTracking);

export default router;