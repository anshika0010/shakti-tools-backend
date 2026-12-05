import prisma from "../prisma/client.js";
import { getCartFilter, validateCoupon } from "../utils/cartHelpers.js";

/* ---------------- CREATE COUPON ---------------- */
export const createCoupon = async (req, res) => {
  try {
    const code = req.body.code?.toUpperCase().trim();
    if (!code) {
      return res.status(400).json({ success: false, message: "Coupon code is required" });
    }

    const existing = await prisma.coupon.findUnique({ where: { code } });
    if (existing) {
      return res.status(400).json({ success: false, message: "Coupon already exists" });
    }

    const coupon = await prisma.coupon.create({
      data: { ...req.body, code },
    });

    res.status(201).json({ success: true, message: "Coupon created successfully", coupon });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ---------------- GET ALL COUPONS ---------------- */
export const getCoupons = async (req, res) => {
  try {
    const where = { isActive: true, showOnCheckout: true };

    let coupons = await prisma.coupon.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    // Agar user logged in hai, already-used coupons filter out karein
    if (req.user?.id) {
      const usedCouponIds = await prisma.couponUsage.findMany({
        where: { userId: req.user.id },
        select: { couponId: true },
      });
      const usedIds = new Set(usedCouponIds.map((u) => u.couponId));
      coupons = coupons.filter((c) => !usedIds.has(c.id));
    }

    res.json({ success: true, count: coupons.length, coupons });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};


/* ---------------- GET ALL COUPONS (Admin — sab dikhein, hidden bhi) ---------------- */
export const getAllCouponsAdmin = async (req, res) => {
  try {
    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.json({ success: true, count: coupons.length, coupons });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
/* ---------------- GET SINGLE COUPON ---------------- */
export const getCoupon = async (req, res) => {
  try {
    const coupon = await prisma.coupon.findUnique({
      where: { id: parseInt(req.params.id) },
    });

    if (!coupon) {
      return res.status(404).json({ success: false, message: "Coupon not found" });
    }

    res.json({ success: true, coupon });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ---------------- UPDATE COUPON ---------------- */
export const updateCoupon = async (req, res) => {
  try {
    const data = { ...req.body };
    if (data.code) data.code = data.code.toUpperCase().trim();

    const coupon = await prisma.coupon.update({
      where: { id: parseInt(req.params.id) },
      data,
    });

    res.json({ success: true, message: "Coupon updated successfully", coupon });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ success: false, message: "Coupon not found" });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ---------------- DELETE COUPON ---------------- */
export const deleteCoupon = async (req, res) => {
  try {
    await prisma.coupon.delete({
      where: { id: parseInt(req.params.id) },
    });
    res.json({ success: true, message: "Coupon deleted successfully" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ success: false, message: "Coupon not found" });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ---------------- APPLY COUPON ---------------- */
export const applyCoupon = async (req, res) => {
  try {
    const { code } = req.body;

    // NAYA — string check bhi add karein
    if (!code || typeof code !== "string" || !code.trim()) {
      return res.status(400).json({ success: false, message: "Coupon code is required" });
    }

    const filter = getCartFilter(req);
    const cart = await prisma.cart.findFirst({
      where: filter,
      include: { items: true },
    });

    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ success: false, message: "Cart empty hai" });
    }

    const totalAmount = cart.items.reduce(
      (total, item) => total + Number(item.price) * item.quantity,
      0
    );

    const { discountAmount } = await validateCoupon(code, totalAmount, req.user?.id, cart.items);
    const finalAmount = Math.round((totalAmount - discountAmount) * 100) / 100;

    const updatedCart = await prisma.cart.update({
      where: { id: cart.id },
      data: {
        couponCode: code.toUpperCase().trim(),
        discountAmount,
        finalAmount,
      },
      include: { items: { include: { product: true } } },
    });

    res.json({ success: true, message: "Coupon applied successfully", cart: updatedCart });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}; 
/* ---------------- REMOVE COUPON ---------------- */
export const removeCoupon = async (req, res) => {
  try {
    const filter = getCartFilter(req);
    const cart = await prisma.cart.findFirst({ where: filter });

    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found" });
    }

    const updatedCart = await prisma.cart.update({
      where: { id: cart.id },
      data: {
        couponCode: null,
        discountAmount: 0,
        finalAmount: Number(cart.totalAmount),
      },
      include: { items: { include: { product: true } } },
    });

    res.json({ success: true, message: "Coupon removed", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};


// Coupon Performance Analytics (Admin)
export const getCouponAnalytics = async (req, res) => {
  try {
    const analytics = await prisma.order.groupBy({
      by: ["couponCode"],
      where: { couponCode: { not: null } },
      _count: { id: true },
      _sum: { discountAmount: true, totalAmount: true },
    });

    const enriched = await Promise.all(
      analytics.map(async (a) => {
        const coupon = await prisma.coupon.findUnique({ where: { code: a.couponCode } });
        return {
          couponCode: a.couponCode,
          totalOrders: a._count.id,
          totalDiscountGiven: a._sum.discountAmount,
          totalRevenue: a._sum.totalAmount,
          coupon,
        };
      })
    );

    res.json({ success: true, analytics: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};