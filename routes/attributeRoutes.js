import express from "express";
const router = express.Router();

import {
  createAttribute,
  getAttributes,
  getAllAttributesAdmin, 
  updateAttribute,
  deleteAttribute,
} from "../controllers/attributeController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

// Public — sirf active attributes
router.get("/", getAttributes);

// Admin — sab attributes (active + inactive), /:id se conflict nahi hoगа kyunki koi /:id route hi nahi hai is file mein
router.get("/dashboard/all", protect, admin, getAllAttributesAdmin); // NAYA

// Admin only
router.post("/", protect, admin, createAttribute);
router.put("/:id", protect, admin, updateAttribute);
router.delete("/:id", protect, admin, deleteAttribute);

export default router;