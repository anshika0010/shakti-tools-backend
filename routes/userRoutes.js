import express from "express";
const router = express.Router();

import {
  getAllUsers,
  getUserById,
  updateUser,
  deleteUser,
  updateUserStatus,
  updateUserRole,
  createAdminUser,
} from "../controllers/userController.js";

import { protect, admin } from "../middleware/authMiddleware.js";

// Sab routes admin-only hain
router.use(protect, admin);

router.post("/admin", createAdminUser);
router.get("/", getAllUsers);
router.get("/:id", getUserById);
router.patch("/:id", updateUser);
router.delete("/:id", deleteUser);
router.patch("/:id/status", updateUserStatus);
router.patch("/:id/role", updateUserRole);

export default router;