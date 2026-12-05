// routes/uploadRoutes.js
import express from "express";
const router = express.Router();

import { uploadImage, uploadMultipleImages } from "../controllers/uploadController.js";
import upload from "../middleware/upload.js";
import { protect } from "../middleware/authMiddleware.js";

router.post("/single", protect, upload.single("image"), uploadImage);
router.post("/multiple", protect, upload.array("images", 3), uploadMultipleImages); // max 3 images

export default router;