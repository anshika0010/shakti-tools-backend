// middleware/identifyUser.js
import jwt from "jsonwebtoken";
import crypto from "crypto";
import prisma from "../prisma/client.js";

export const identifyUser = async (req, res, next) => {
  try {
    const token =
      req.cookies?.token || req.headers?.authorization?.split(" ")[1];

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await prisma.user.findUnique({
          where: { id: decoded.id },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true,
            // password intentionally excluded
          },
        });
        if (user) req.user = user;
      } catch (err) {
        // invalid/expired token — guest ki tarah treat karo, error mat throw karo
      }
    }

    // Agar user login nahi hai to guestId cookie assign/read karo
   if (!req.user) {
  let guestId = req.cookies?.guestId;
  if (!guestId) {
    guestId = crypto.randomUUID();

    // NAYA — production (HTTPS) mein secure+none, local (HTTP) mein secure false+lax
    const isProduction = process.env.NODE_ENV === "production";

    res.cookie("guestId", guestId, {
      maxAge: 30 * 24 * 60 * 60 * 1000,
      httpOnly: true,
      secure: isProduction,              // NAYA — production mein true (HTTPS zaroorī)
      sameSite: isProduction ? "none" : "lax", // NAYA — production mein cross-domain allow
    });
  }
  req.guestId = guestId;
}

    next();
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};