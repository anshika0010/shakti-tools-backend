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

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      console.error("JWT verify error:", err.message);
      return res.status(401).json({
        success: false,
        message: "Not authorized, invalid token",
      });
    }

    // DB lookup — connection drop pe ek baar retry. DB error ko 401 nahi bhejte,
    // warna frontend user ko galti se logout kar deta hai.
    let user;
    try {
      user = await prisma.user.findUnique({ where: { id: decoded.id } });
    } catch (err) {
      console.warn("protect: user lookup failed, retrying once:", err.message);
      user = await prisma.user.findUnique({ where: { id: decoded.id } });
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found",
      });
    }

    req.user = user;
    next();
  } catch (err) {
    console.error("protect: database error:", err.message);
    res.status(503).json({
      success: false,
      message: "Service temporarily unavailable, please try again",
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