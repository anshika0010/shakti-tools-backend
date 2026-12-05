// routes/offerRoutes.js
import express from "express";
const router = express.Router();

import {
  createOffer,
  getActiveOffers,
  getOfferForProduct,
  getAllOffersAdmin,
  updateOffer,
  deleteOffer,
} from "../controllers/offerController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

// Public
router.get("/", getActiveOffers);
router.get("/product/:productId", getOfferForProduct);

// Admin
router.get("/dashboard/all", protect, admin, getAllOffersAdmin);
router.post("/", protect, admin, createOffer);
router.put("/:id", protect, admin, updateOffer);
router.delete("/:id", protect, admin, deleteOffer);

export default router;