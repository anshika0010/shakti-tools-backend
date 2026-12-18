import express from "express";
const router = express.Router();

import {
  submitBusinessQuote,
  getAllBusinessQuotes,
  getBusinessQuoteById,
  updateBusinessQuoteStatus,
  deleteBusinessQuote,
} from "../controllers/businessQuoteController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import { quoteLimiter } from "../middleware/rateLimiter.js";

// Public
router.post("/", quoteLimiter, submitBusinessQuote);

// Admin
router.get("/dashboard/all", protect, admin, getAllBusinessQuotes);
router.get("/:id", protect, admin, getBusinessQuoteById);
router.patch("/:id/status", protect, admin, updateBusinessQuoteStatus);
router.delete("/:id", protect, admin, deleteBusinessQuote);

export default router;
