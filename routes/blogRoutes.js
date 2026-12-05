import express from "express";
const router = express.Router();

import {
  createBlog,
  getBlogs,
  getAllBlogsAdmin,
  getBlog,
  getBlogAdmin,
  updateBlog,
  deleteBlog,
} from "../controllers/blogController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

// Public
router.get("/", getBlogs);
router.get("/:slug", getBlog);

// Admin
router.get("/dashboard/all", protect, admin, getAllBlogsAdmin);
router.get("/dashboard/:id", protect, admin, getBlogAdmin);
router.post("/", protect, admin, upload.single("featuredImage"), createBlog);
router.put("/:id", protect, admin, upload.single("featuredImage"), updateBlog);
router.delete("/:id", protect, admin, deleteBlog);

export default router;