import express from "express";
const router = express.Router();

import {
  submitContact,
  getAllContactMessages,
  updateContactStatus,
  deleteContactMessage,
} from "../controllers/contactController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import { contactLimiter } from "../middleware/rateLimiter.js";

// Public
router.post("/", contactLimiter, submitContact);

// Admin
router.get("/dashboard/all", protect, admin, getAllContactMessages);
router.patch("/:id/status", protect, admin, updateContactStatus);
router.delete("/:id", protect, admin, deleteContactMessage);

export default router;