// routes/goalRoutes.js
import express from "express";
const router = express.Router();

import {
  createGoal,
  getGoals,
  getAllGoalsAdmin, 
  getProductsByGoal,
  updateGoal,
  deleteGoal,
  assignGoalsToProduct,
} from "../controllers/goalController.js";

import { protect, admin } from "../middleware/authMiddleware.js";
import upload from "../middleware/upload.js";

// Public
router.get("/", getGoals);
// Admin — specific routes 
router.get("/dashboard/all", protect, admin, getAllGoalsAdmin); 

router.get("/:slug/products", getProductsByGoal);

// Admin
router.post("/", protect, admin, upload.single("image"), createGoal);
router.put("/:id", protect, admin, upload.single("image"), updateGoal);
router.delete("/:id", protect, admin, deleteGoal);
router.post("/assign", protect, admin, assignGoalsToProduct);

export default router;