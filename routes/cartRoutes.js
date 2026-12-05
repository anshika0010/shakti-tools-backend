import express from "express";
const router = express.Router();

import {
  addToCart,
  getCart,
  updateCart,
  removeItem,
  clearCart,
  mergeGuestCart,
} from "../controllers/cartController.js";

import { identifyUser } from "../middleware/identifyUser.js";
import { protect } from "../middleware/authMiddleware.js";

// Cart routes — guest + logged-in dono ke liye khule
router.post("/", identifyUser, addToCart);
router.get("/", identifyUser, getCart);
router.put("/:itemId", identifyUser, updateCart);   
router.delete("/:itemId", identifyUser, removeItem); 
router.delete("/", identifyUser, clearCart);

// Login ke baad frontend ye call kare (login controller se bhi call kar sakte ho)
router.post("/merge", protect, mergeGuestCart);

export default router;