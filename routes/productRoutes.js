import express from "express";
import { protect, admin } from "../middleware/authMiddleware.js";
import { identifyUser } from "../middleware/identifyUser.js"; // NAYA — import add kiya
import upload from "../middleware/upload.js";

const router = express.Router();

import {
  createProduct,
  getProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  getTopSellingProducts,
  getAllProductsAdmin,
  getRecentProducts,
  getFeaturedProducts,
  getTrendingProducts,
  getTopRatedProducts,
  getPopularProducts,
  getHomeProducts,
  getProductSlugBySku,
  toggleFeatured,
  toggleProductSection,
  searchProducts,
  getRelatedProducts,
  toggleProductStatus,
   updateProductStatus,
   getComboProducts,
   filterProducts,
   checkSkuExists,
} from "../controllers/productController.js";

const productUpload = upload.fields([
  { name: "featuredimg", maxCount: 1 },
  { name: "images", maxCount: 6 },
  { name: "variantImages", maxCount: 30},
]);

router.get("/top-selling", getTopSellingProducts);
router.get("/dashboard/all", protect, admin, getAllProductsAdmin);
router.get("/check-sku", protect, admin, checkSkuExists); // NAYA — admin form mein duplicate SKU check (/:identifier se pehle hona chahiye)

router.post(
  "/",
  protect,
  admin,
  productUpload,
  createProduct
);

router.get("/", getProducts);
router.get("/home", getHomeProducts);
router.get("/by-sku/:sku", getProductSlugBySku); // purane URLs ke 301 redirect ke liye
router.get("/recent", getRecentProducts);
router.get("/featured", getFeaturedProducts);
router.get("/trending", getTrendingProducts);
router.get("/top-rated", getTopRatedProducts);
router.get("/popular", getPopularProducts);
router.get("/search", identifyUser, searchProducts); 
router.get("/combo", getComboProducts); 
router.get("/:identifier/related", getRelatedProducts);
router.get("/filter", filterProducts);

router.get("/:identifier", getProduct);

router.patch("/:id/featured", protect, admin, toggleFeatured);
router.put("/:id", protect, admin, productUpload, updateProduct);
router.delete("/:id", protect, admin, deleteProduct);
router.patch("/:id/section/:section", protect, admin, toggleProductSection);
// router.patch("/:id/status", protect, admin, toggleProductStatus);
router.patch("/:id/status", protect, admin, updateProductStatus);


export default router;