import bcrypt from "bcryptjs";
import prisma from "../prisma/client.js";
import crypto from "crypto";
import transporter from "../config/mailer.js";
import generateToken from "../utils/generateToken.js";

const MAX_ATTEMPTS = 5;
const LOCK_TIME = 15 * 60 * 1000; // 15 minutes

// Guest cart aur wishlist ko user account me merge karne wala helper
const mergeGuestCartIfExists = async (req, res, userId) => {
  const guestId = req.cookies?.guestId;
  if (!guestId) return;

  // ---- Cart Merge ----
  const guestCart = await prisma.cart.findUnique({
    where: { guestId },
    include: { items: true },
  });

  if (guestCart && guestCart.items.length > 0) {
    let userCart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    });

    if (!userCart) {
      userCart = await prisma.cart.create({
        data: { userId },
        include: { items: true },
      });
    }

    for (const gItem of guestCart.items) {
      // FIX: variantId se match karo, product+flavour+size se nahi
      const existing = userCart.items.find(
        (uItem) => uItem.variantId === gItem.variantId
      );

      if (existing) {
        await prisma.cartItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + gItem.quantity },
        });
      } else {
        await prisma.cartItem.create({
          data: {
            cartId: userCart.id,
            productId: gItem.productId,
            variantId: gItem.variantId, 
            quantity: gItem.quantity,
            flavour: gItem.flavour,
            size: gItem.size,
            price: gItem.price,
          },
        });
      }
    }

    const items = await prisma.cartItem.findMany({ where: { cartId: userCart.id } });
    const totalAmount = items.reduce(
      (total, item) => total + Number(item.price) * item.quantity,
      0
    );
    await prisma.cart.update({ where: { id: userCart.id }, data: { totalAmount } });
    await prisma.cart.delete({ where: { id: guestCart.id } });
  }

  // ---- Wishlist Merge ----
  const guestWishlistItems = await prisma.wishlist.findMany({ where: { guestId } });

  for (const item of guestWishlistItems) {
    const alreadyExists = await prisma.wishlist.findFirst({
      where: { userId, productId: item.productId },
    });

    if (!alreadyExists) {
      await prisma.wishlist.update({
        where: { id: item.id },
        data: { userId, guestId: null },
      });
    } else {
      await prisma.wishlist.delete({ where: { id: item.id } });
    }
  }

  res.clearCookie("guestId");
};

// Response me consistent user object bhejne ka helper
const formatUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isVerified: user.isVerified,
});

// Register
export const register = async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const userExist = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (userExist) {
      return res.status(400).json({
        success: false,
        message: "Email already exists",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    let user;
    try {
      user = await prisma.user.create({
        data: {
          name,
          email: email.toLowerCase(),
          phone,
          password: hashedPassword,
        },
      });
    } catch (err) {
      if (err.code === "P2002") {
        const field = err.meta?.target?.[0] || "field";
        return res.status(400).json({
          success: false,
          message: `${field} already exists`,
        });
      }
      throw err;
    }

    await mergeGuestCartIfExists(req, res, user.id);

    res.status(201).json({
      success: true,
      token: generateToken(user.id),
      user: formatUser(user),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Account locked check
    const isLocked = user.lockUntil && user.lockUntil > new Date();
    if (isLocked) {
      const minutesLeft = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(423).json({
        success: false,
        message: `Account locked due to multiple failed attempts. Try again in ${minutesLeft} minute(s).`,
      });
    }

    // Account disabled check
    if (!user.status) {
      return res.status(403).json({
        success: false,
        message: "Your account has been disabled. Contact support.",
      });
    }

    const match = await bcrypt.compare(password, user.password);

    if (!match) {
      const newAttempts = user.loginAttempts + 1;
      const shouldLock = newAttempts >= MAX_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          loginAttempts: shouldLock ? 0 : newAttempts,
          lockUntil: shouldLock ? new Date(Date.now() + LOCK_TIME) : null,
        },
      });

      const attemptsLeft = MAX_ATTEMPTS - newAttempts;
      return res.status(401).json({
        success: false,
        message:
          attemptsLeft > 0
            ? `Invalid email or password. ${attemptsLeft} attempt(s) left.`
            : "Account locked due to multiple failed attempts. Try again in 15 minutes.",
      });
    }

    // Successful login — reset attempts
    if (user.loginAttempts > 0) {
      await prisma.user.update({
        where: { id: user.id },
        data: { loginAttempts: 0, lockUntil: null },
      });
    }

    await mergeGuestCartIfExists(req, res, user.id);

    res.json({
      success: true,
      token: generateToken(user.id),
      user: formatUser(user),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Logout
export const logout = async (req, res) => {
  res.json({
    success: true,
    message: "Logout Successfully",
  });
};

// Get Profile
export const getProfile = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.json({
      success: true,
      user: formatUser(user),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Update Profile
export const updateProfile = async (req, res) => {
  try {
    const { name, phone } = req.body;

    const existing = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    let user;
    try {
      user = await prisma.user.update({
        where: { id: req.user.id },
        data: {
          name: name || existing.name,
          phone: phone || existing.phone,
        },
      });
    } catch (err) {
      if (err.code === "P2002") {
        return res.status(400).json({
          success: false,
          message: "Phone number already in use",
        });
      }
      throw err;
    }

    res.json({
      success: true,
      user: formatUser(user),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};


export const sendResetOtp = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

    // Security ke liए — email exist na kare to bhi generic message dein
    if (!user) {
      return res.json({ success: true, message: "If this email exists, an OTP has been sent" });
    }

    // 6-digit OTP generate karein
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes valid

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetOtp: otp,
        resetOtpExpires: otpExpires,
      },
    });

    await transporter.sendMail({
     from: `"Shakti Tools & Hardware Store" <${process.env.EMAIL_FROM}>`,
      to: user.email,
      subject: "Your Password Reset OTP",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto;">
          <h2>Password Reset OTP</h2>
          <p>Hi ${user.name},</p>
          <p>Use the code below to reset your password. This OTP is valid for 10 minutes.</p>
          <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; margin: 24px 0; padding: 16px; background: #f5f5f5; border-radius: 8px;">
            ${otp}
          </div>
          <p>If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    res.json({ success: true, message: "If this email exists, an OTP has been sent" });
  } catch (error) {
    console.error("sendResetOtp:", error);
    res.status(500).json({ success: false, message: "Could not process request. Please try again." });
  }
};

// Step 2 — OTP verify karke naya password set karta hai
export const verifyOtpAndResetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Email, OTP and new password are required" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
    }

    const user = await prisma.user.findFirst({
      where: {
        email: email.toLowerCase(),
        resetOtp: otp,
        resetOtpExpires: { gt: new Date() }, // OTP expire na hua ho
      },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: "Invalid or expired OTP" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetOtp: null,
        resetOtpExpires: null,
      },
    });

    res.json({ success: true, message: "Password reset successfully. Please login with your new password." });
  } catch (error) {
    console.error("verifyOtpAndResetPassword:", error);
    res.status(500).json({ success: false, message: "Could not reset password. Please try again." });
  }
};

// Optional — sirf OTP resend karne ke liए (agar user ne miss kar diya)
export const resendResetOtp = sendResetOtp; // same function reuse ho sakta hai