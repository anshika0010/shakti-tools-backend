// routes/featuredBannerRoutes.js
import express from "express";
const router = express.Router();

import {
  createFeaturedBanner,
  getFeaturedBanners,
  getAllFeaturedBannersAdmin,
  getFeaturedBanner,
  updateFeaturedBanner,
  deleteFeaturedBanner,
} from "../controllers/featuredBannerController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

const bannerUpload = upload.fields([
  { name: "image", maxCount: 1 },
  { name: "mobileImage", maxCount: 1 },
]);

// Public
router.get("/", getFeaturedBanners);

// Admin — specific route
router.get("/dashboard/all", protect, admin, getAllFeaturedBannersAdmin);
router.get("/dashboard/:id", protect, admin, getFeaturedBanner);

router.post("/", protect, admin, bannerUpload, createFeaturedBanner);
router.put("/:id", protect, admin, bannerUpload, updateFeaturedBanner);
router.delete("/:id", protect, admin, deleteFeaturedBanner);

export default router;