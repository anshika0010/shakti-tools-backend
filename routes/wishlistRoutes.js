import express from "express";
const router = express.Router();

import {
  addToWishlist,
  getWishlist,
  checkWishlistStatus,
  removeWishlist,
  toggleWishlist,
  moveToCart,
  clearWishlist,
} from "../controllers/wishlistController.js";

import { identifyUser } from "../middleware/identifyUser.js";


router.post("/", identifyUser, addToWishlist);
router.get("/", identifyUser, getWishlist);
router.get("/check/:productId", identifyUser, checkWishlistStatus);
router.post("/toggle", identifyUser, toggleWishlist);
router.post("/move-to-cart/:productId", identifyUser, moveToCart);
router.delete("/:productId", identifyUser, removeWishlist);
router.delete("/", identifyUser, clearWishlist);

export default router;