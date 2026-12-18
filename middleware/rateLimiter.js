// middleware/rateLimiter.js
import rateLimit from "express-rate-limit";

// General API rate limiter — sabhi routes ke liए default
export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 2000, // is window mein max 200 requests per IP
  message: { success: false, message: "Too many requests. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Login — strict limit (brute-force se bachाव ke liए)
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // sirf 5 login attempts per IP is window mein
  message: { success: false, message: "Too many login attempts. Please try again after 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // NAYA — successful login count na ho, sirf failed attempts
});

// OTP/Forgot Password — bahut strict (spam email bhejने se bachaव)
export const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 3, // sirf 3 OTP requests per IP is window mein
  message: { success: false, message: "Too many OTP requests. Please try again after 10 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Product creation/update (admin) — thoda loose, kyunki legitimate use zyada ho sakta hai
export const adminWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: "Too many requests. Please slow down." },
});

// Checkout/Payment — moderate (fraud/spam order attempts se bachaव)
export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, message: "Too many payment attempts. Please try again later." },
});

export const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // ek IP se max 5 messages per hour
  message: { success: false, message: "Too many messages sent. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});
export const quoteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // ek IP se max 5 quote requests per hour
  message: { success: false, message: "Too many quote requests. Please try again later or WhatsApp us." },
  standardHeaders: true,
  legacyHeaders: false,
});
