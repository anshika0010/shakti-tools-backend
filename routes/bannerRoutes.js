import express from "express";
const router = express.Router();

import {
  createBanner,
  getBanners,
  getAllBannersAdmin,
  getBanner,
  updateBanner,
  deleteBanner,
} from "../controllers/bannerController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

const bannerUpload = upload.fields([
  { name: "desktopImage", maxCount: 1 },
  { name: "mobileImage", maxCount: 1 },
]);

router.get("/", getBanners);
router.get("/dashboard/all", protect, admin, getAllBannersAdmin);
router.post("/dashboard", protect, admin, bannerUpload, createBanner);
router.get("/dashboard/:id", protect, admin, getBanner);
router.put("/dashboard/:id", protect, admin, bannerUpload, updateBanner);
router.delete("/dashboard/:id", protect, admin, deleteBanner);

export default router;