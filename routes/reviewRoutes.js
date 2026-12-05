// routes/reviewRoutes.js
import express from "express";

import { protect, admin } from "../middleware/authMiddleware.js"; 
const router = express.Router();

import {
  addReview,
  getProductReviews,
  updateReview,
  deleteReview,
  addReviewAdmin
} from "../controllers/reviewController.js";

import upload from "../middleware/upload.js";

router.post("/dashboard/add", protect, admin, upload.array("images", 3), addReviewAdmin);

router.post("/", protect, upload.array("images", 3), addReview);
router.get("/:productId", getProductReviews);
router.put("/:id", protect, upload.array("images", 3), updateReview);
router.delete("/:id", protect, deleteReview);


export default router;