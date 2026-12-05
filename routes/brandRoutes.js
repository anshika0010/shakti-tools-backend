import express from "express";
const router = express.Router();

import {
  createBrand,
  getBrands,
  getAllBrandsAdmin, 
  getBrand,
  updateBrand,
  deleteBrand,
  getBrandProducts
} from "../controllers/brandController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

// Public
router.get("/", getBrands);

// Admin — specific route 
router.get("/dashboard/all", protect, admin, getAllBrandsAdmin);
router.get("/:slug/products", getBrandProducts); 

router.get("/:identifier", getBrand);

// Admin only
router.post("/", protect, admin, upload.single("logo"), createBrand);
router.put("/:id", protect, admin, upload.single("logo"), updateBrand);
router.delete("/:id", protect, admin, deleteBrand);

export default router;