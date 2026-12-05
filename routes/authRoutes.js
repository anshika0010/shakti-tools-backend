import express from "express";
import { loginLimiter, otpLimiter } from "../middleware/rateLimiter.js";

import {
  register,
  login,
  logout,
  getProfile,
  updateProfile,
  sendResetOtp,
  verifyOtpAndResetPassword,
  resendResetOtp
} from "../controllers/authController.js";

const router = express.Router();

import { protect } from "../middleware/authMiddleware.js";

router.post("/register", register);

router.post("/login", loginLimiter, login);

router.post("/logout", protect, logout);

router.get("/profile", protect, getProfile);

router.put("/profile", protect, updateProfile);

router.post("/forgot-password", otpLimiter, sendResetOtp);
router.post("/reset-password", otpLimiter, verifyOtpAndResetPassword);
router.post("/resend-otp", otpLimiter, resendResetOtp);
export default router;