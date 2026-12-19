import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import { generalLimiter } from "./middleware/rateLimiter.js";
import productRoutes from "./routes/productRoutes.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import cartRoutes from "./routes/cartRoutes.js";
import wishlistRoutes from "./routes/wishlistRoutes.js";
import addressRoutes from "./routes/addressRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import couponRoutes from "./routes/coupon.js"
import dashboardRoutes from "./routes/dashboardRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import webhookRoutes from "./routes/webhookRoutes.js";
import velocityRoutes from "./routes/velocityRoutes.js";
import bannerRoutes from "./routes/bannerRoutes.js";
import attributeRoutes from "./routes/attributeRoutes.js";
import brandRoutes from "./routes/brandRoutes.js";
import blogRoutes from "./routes/blogRoutes.js";
import goalRoutes from "./routes/goalRoutes.js";
import featuredBannerRoutes from "./routes/featuredBannerRoutes.js";
import pageSeoRoutes from "./routes/pageSeoRoutes.js";
import offerRoutes from "./routes/offerRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import businessQuoteRoutes from "./routes/businessQuoteRoutes.js";
import storeSettingRoutes from "./routes/storeSettingRoutes.js";


const app = express();

// NAYA — Nginx/Cloudflare proxy ke peeche hai, isliए trust proxy zaroori hai
// warna rate limiter sabhi requests ko ek hi (proxy) IP maan lega
app.set("trust proxy", 1);

// Connect Database
// connectDB();

// Middleware
app.use(
  cors({
       origin: [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://192.168.29.59:3000",
      "http://192.168.29.59:3001",
      "http://66.116.242.51:3033",
      "https://sths-admin.onrender.com",
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept"],
  })
);

app.use(
  "/api/razorpay/webhook",
  express.raw({ type: "application/json" })
);

// JSON responses gzip hoke jaayenge — product lists ~70-80% chhoti
app.use(compression());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// NAYA — general rate limiter, sabhi /api routes pe (webhook route se pehle ho chuka hai, isliए wo affect nahi hoga)
app.use("/api", generalLimiter);

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "API Running Successfully",
  });
});

// Routes
app.use("/api/banners", bannerRoutes);
app.use("/api/products", productRoutes);
app.use("/api/category", categoryRoutes);
app.use("/api/auth", authRoutes);
app.use('/api', couponRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/address", addressRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/razorpay", webhookRoutes);
app.use("/api/dashboard/users", userRoutes);
app.use("/api/velocity", velocityRoutes);
app.use("/api/attributes", attributeRoutes);
app.use("/api/brands", brandRoutes);
app.use("/api/blogs", blogRoutes);
app.use("/api/goals", goalRoutes);
app.use("/api/featured-banners", featuredBannerRoutes);
app.use("/api/page-seo", pageSeoRoutes);
app.use("/api/offers", offerRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/business-quote", businessQuoteRoutes);
app.use("/api/settings", storeSettingRoutes);


app.use((err, req, res, next) => {
  if (err.name === "MulterError") {
    console.error("Multer error:", err.message, "field:", err.field);
    return res.status(400).json({
      success: false,
      message: `File upload error: ${err.message} (field: ${err.field || "unknown"})`,
    });
  }
  console.error("Unhandled error:", err);
  res.status(500).json({ success: false, message: "Internal server error" });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});