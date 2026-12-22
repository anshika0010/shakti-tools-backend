import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import redis from "../config/redis.js";

const P = `shaktitools:${process.env.NODE_ENV || "dev"}:rl:`;

const store = (prefix) =>
  new RedisStore({
    prefix: P + prefix,
    sendCommand: (...args) => redis.call(...args),
  });

// Login — to stop brute force attack 
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  store: store("login:"),
  message: { success: false, message: "Too many login attempts. Please try again in 15 minutes." },
});

// Register — to stop fake account spam 
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: store("register:"),
  message: { success: false, message: "Too many accounts created. Please try again later." },
});

// Sab API pe general limit
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 150,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: store("api:"),
  message: { success: false, message: "Too many requests. Please slow down." },
});