import express from "express";
const router = express.Router();

import {
  createCategory,
  getCategories,
  getAllCategoriesFlat,
  getAllCategoriesAdmin, 
  getCategory,
  updateCategory,
  deleteCategory,
  getCategoryProducts
} from "../controllers/categoryController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

router.get("/", getCategories);              // nested tree
router.get("/flat", getAllCategoriesFlat);    // flat list (admin dropdown)
router.get("/dashboard/all", protect, admin, getAllCategoriesAdmin);
router.get("/:identifier/products", getCategoryProducts);
router.get("/:identifier", getCategory);

router.post("/", protect, admin, upload.single("image"), createCategory);
router.put("/:id", protect, admin, upload.single("image"), updateCategory);
router.delete("/:id", protect, admin, deleteCategory);

export default router;