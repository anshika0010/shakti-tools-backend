import express from "express";
import { getStoreSettings, updateStoreSettings } from "../controllers/storeSettingController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

const router = express.Router();

// Public — footer, contact page, schema yahin se padhte hain
router.get("/", getStoreSettings);

// Admin
router.put("/", protect, admin, updateStoreSettings);

export default router;
