// controllers/dashboardController.js
import prisma from "../prisma/client.js";

export const getDashboard = async (req, res) => {
  try {
    const userId = req.user.id;

    const [
      profile,
      recentOrders,
      totalOrders,
      wishlistCount,
      addressCount,
      cart,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isVerified: true,
          createdAt: true,
        },
      }),
      prisma.order.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 5, // sirf recent 5 orders — poori history alag API se
        select: {
          id: true,
          orderNumber: true,
          totalAmount: true,
          status: true,
          paymentStatus: true,
          createdAt: true,
          items: { select: { productName: true, quantity: true } },
        },
      }),
      prisma.order.count({ where: { userId } }),
      prisma.wishlist.count({ where: { userId } }),
      prisma.address.count({ where: { userId } }),
      prisma.cart.findUnique({
        where: { userId },
        include: { items: true },
      }),
    ]);

    res.json({
      success: true,
      profile,
      stats: {
        totalOrders,
        wishlistCount,
        addressCount,
        cartItemCount: cart?.items?.length || 0,
      },
      recentOrders,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin Dashboard — poore platform ke stats
export const getAdminDashboard = async (req, res) => {
  try {
    const [
      totalUsers,
      totalOrders,
      totalRevenue,
      pendingOrders,
      recentOrders,
      totalProducts,
      lowStockVariants,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "user" } }),

      prisma.order.count(),

      // Sirf paid orders ka total revenue
      prisma.order.aggregate({
        where: { paymentStatus: "paid" },
        _sum: { totalAmount: true },
      }),

      prisma.order.count({ where: { status: "pending" } }),

      prisma.order.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          orderNumber: true,
          totalAmount: true,
          status: true,
          paymentStatus: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
        },
      }),

      prisma.product.count(),

      // Kam stock wale variants (jaise 10 se kam) — restock alert ke liye
      prisma.productVariant.count({ where: { stockQuantity: { lte: 10 } } }),
    ]);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalOrders,
        totalPaymentReceived: totalRevenue._sum.totalAmount || 0,
        pendingOrders,
        totalProducts,
        lowStockVariants,
      },
      recentOrders,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


// Helper — period ke hisaab se start date nikalta hai
function getStartDate(period) {
  const now = new Date();
  switch (period) {
    case "daily":
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    case "weekly": {
      const start = new Date(now);
      start.setDate(now.getDate() - 6); // last 7 din (aaj sahit)
      start.setHours(0, 0, 0, 0);
      return start;
    }
    case "monthly":
      return new Date(now.getFullYear(), now.getMonth(), 1);
    case "yearly":
      return new Date(now.getFullYear(), 0, 1);
    case "total":
    default:
      return null; // koi filter nahi — sab data
  }
}

// Reports — daily/weekly/monthly/yearly/total
export const getReports = async (req, res) => {
  try {
    const period = req.query.period || "total"; // daily | weekly | monthly | yearly | total
    const validPeriods = ["daily", "weekly", "monthly", "yearly", "total"];

    if (!validPeriods.includes(period)) {
      return res.status(400).json({
        success: false,
        message: `Invalid period. Must be one of: ${validPeriods.join(", ")}`,
      });
    }

    const startDate = getStartDate(period);
    const dateFilter = startDate ? { createdAt: { gte: startDate } } : {};

    const [newUsers, totalOrders, revenueResult, ordersByStatus] = await Promise.all([
      // Naye register hue users
      prisma.user.count({
        where: { role: "user", ...dateFilter },
      }),

      // Total orders is period mein
      prisma.order.count({
        where: dateFilter,
      }),

      // Revenue — sirf paid orders ka sum
      prisma.order.aggregate({
        where: { paymentStatus: "paid", ...dateFilter },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),

      // Status ke hisaab se breakdown (pending, confirmed, delivered, etc.)
      prisma.order.groupBy({
        by: ["status"],
        where: dateFilter,
        _count: { id: true },
      }),
    ]);

    res.json({
      success: true,
      period,
      dateRange: {
        from: startDate ? startDate.toISOString() : "all-time",
        to: new Date().toISOString(),
      },
      report: {
        newUsers,
        totalOrders,
        paidOrders: revenueResult._count.id,
        totalRevenue: revenueResult._sum.totalAmount || 0,
        ordersByStatus: ordersByStatus.map((s) => ({
          status: s.status,
          count: s._count.id,
        })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};