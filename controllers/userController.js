import bcrypt from "bcryptjs";
import validator from "validator";
import prisma from "../prisma/client.js";

// Response me consistent user object bhejne ka helper (password kabhi expose nahi)
const formatUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isVerified: user.isVerified,
  status: user.status,
  createdAt: user.createdAt,
});

// Get All Users (Admin) — pagination + search ke saath
export const getAllUsers = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const search = req.query.search;
    const role = req.query.role;

    const where = {
      ...(search && {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ],
      }),
      ...(role && { role }),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      success: true,
      count: users.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      users: users.map(formatUser),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single User By ID (Admin)
export const getUserById = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: parseInt(req.params.id) },
      include: {
        addresses: true,
        orders: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, orderNumber: true, totalAmount: true, status: true, createdAt: true },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const { password, ...safeUser } = user;

    res.json({ success: true, user: safeUser });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update User Status — enable/disable account (Admin)
export const updateUserStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (typeof status !== "boolean") {
      return res.status(400).json({ success: false, message: "Status must be true or false" });
    }

    const user = await prisma.user.update({
      where: { id: parseInt(req.params.id) },
      data: { status },
    });

    res.json({
      success: true,
      message: `User ${status ? "enabled" : "disabled"} successfully`,
      user: formatUser(user),
    });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update User (Admin) — name, email, phone edit
export const updateUser = async (req, res) => {
  try {
    const { name, email, phone } = req.body;

    const existing = await prisma.user.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const user = await prisma.user.update({
      where: { id: existing.id },
      data: {
        name: name ?? existing.name,
        email: email ? email.toLowerCase() : existing.email,
        phone: phone ?? existing.phone,
      },
    });

    res.json({
      success: true,
      message: "User updated successfully",
      user: formatUser(user),
    });
  } catch (error) {
    if (error.code === "P2002") {
      const field = error.meta?.target?.[0] || "field";
      return res.status(400).json({ success: false, message: `${field} already in use` });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete User (Admin) — hard delete, sirf tab jab koi order/address/coupon-usage history na ho
export const deleteUser = async (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    // Order/Address/CouponUsage FK RESTRICT hai — history wale user ko delete nahi kar sakte,
    // unko disable karna hi safe tareeka hai
    const [orderCount, addressCount, couponUsageCount] = await Promise.all([
      prisma.order.count({ where: { userId } }),
      prisma.address.count({ where: { userId } }),
      prisma.couponUsage.count({ where: { userId } }),
    ]);

    if (orderCount > 0 || addressCount > 0 || couponUsageCount > 0) {
      return res.status(400).json({
        success: false,
        message:
          "This user has order/address/coupon history and cannot be deleted. Disable the account instead.",
      });
    }

    await prisma.user.delete({ where: { id: userId } });

    res.json({ success: true, message: "User deleted successfully" });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    if (error.code === "P2003") {
      return res.status(400).json({
        success: false,
        message: "This user has related records and cannot be deleted. Disable the account instead.",
      });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update User Role — admin bana sakte hain (Admin only, dangerous action)
export const updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;

    if (!["user", "admin"].includes(role)) {
      return res.status(400).json({ success: false, message: "Role must be 'user' or 'admin'" });
    }

    const user = await prisma.user.update({
      where: { id: parseInt(req.params.id) },
      data: { role },
    });

    res.json({
      success: true,
      message: `User role updated to ${role}`,
      user: formatUser(user),
    });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Create Admin User (Admin only) — naya admin banane ke liye
export const createAdminUser = async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: "Name, email and password are required" });
    }
    if (!validator.isEmail(email)) {
      return res.status(400).json({ success: false, message: "Invalid email" });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email: normalizedEmail }, ...(phone ? [{ phone }] : [])],
      },
    });
    if (existing) {
      return res.status(409).json({ success: false, message: "User with this email or phone already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email: normalizedEmail,
        phone: phone || null,
        password: hashedPassword,
        role: "admin",
        isVerified: true,
      },
    });

    res.status(201).json({
      success: true,
      message: "Admin user created successfully",
      user: formatUser(user),
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ success: false, message: "User with this email or phone already exists" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};
