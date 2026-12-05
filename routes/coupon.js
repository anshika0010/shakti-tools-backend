import express from "express";
import {
  createCoupon,
  getCoupons,
  getCoupon,
  updateCoupon,
  deleteCoupon,
  applyCoupon,
  removeCoupon,
  getCouponAnalytics,
  getAllCouponsAdmin,
} from "../controllers/couponController.js";

import { identifyUser } from "../middleware/identifyUser.js";
import { protect, admin } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/test-coupon-route", (req, res) => {
  res.json({ working: true });
});

// ⚠️ analytics route ko /:id se PEHLE rakhna hai, warna "analytics" ko id samajh lega
router.get("/dashboard/coupons/analytics", protect, admin, getCouponAnalytics);
router.get("/dashboard/coupons", protect, admin, getAllCouponsAdmin);

// Admin routes — coupon manage karna sirf admin ka kaam hai
router.post("/dashboard/coupons", protect, admin, createCoupon);
router.get("/coupons", identifyUser, getCoupons);
router.get("/dashboard/coupons/:id", protect, admin, getCoupon);
router.put("/dashboard/coupons/:id", protect, admin, updateCoupon);
router.delete("/dashboard/coupons/:id", protect, admin, deleteCoupon);

// Cart coupon routes — guest + logged-in dono ke liye, isliye identifyUser
router.post("/cart/apply-coupon", identifyUser, applyCoupon);
router.delete("/cart/remove-coupon", identifyUser, removeCoupon);

export default router;