// routes/dashboardRoutes.js
import express from "express";
const router = express.Router();

import { getDashboard , getAdminDashboard , getReports } from "../controllers/dashboardController.js";
import { protect ,admin } from "../middleware/authMiddleware.js";

router.get("/", protect, getDashboard);
router.get("/details", protect, admin, getAdminDashboard); 
router.get("/reports", protect, admin, getReports); 

export default router;