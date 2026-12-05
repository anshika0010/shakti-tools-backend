import jwt from "jsonwebtoken";
import prisma from "../prisma/client.js";

export const protect = async (req, res, next) => {
  try {
    const token =
      req.cookies?.token || req.headers?.authorization?.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Not authorized, no token",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found",
      });
    }

    req.user = user;
    next();
  } catch (err) {
            console.error("JWT verify error:", err.message);

    res.status(401).json({
      success: false,
      message: "Not authorized, invalid token",
    });
  }
};

// Admin-only routes ke liye
export const admin = (req, res, next) => {
  if (req.user && req.user.role === "admin") {
    return next();
  }
  res.status(403).json({
    success: false,
    message: "Access denied. Admin only.",
  });
};