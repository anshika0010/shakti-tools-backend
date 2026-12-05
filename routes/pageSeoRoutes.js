// routes/pageSeoRoutes.js
import express from "express";
const router = express.Router();

import { upsertPageSeo, getPageSeo, getAllPagesSeo ,createPage , deletePage} from "../controllers/pageSeoController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

// Public
router.get("/:pageKey", getPageSeo);

// Admin
router.get("/dashboard/all", protect, admin, getAllPagesSeo);
router.put("/:pageKey", protect, admin, upsertPageSeo);
router.post("/dashboard/create", protect, admin, createPage); // NAYA
router.delete("/dashboard/:pageKey", protect, admin, deletePage);

export default router;