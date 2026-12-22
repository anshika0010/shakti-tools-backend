import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";

// Helper — files ko Cloudinary pe upload karke URLs return karta hai
const uploadReviewImages = async (files) => {
  if (!files || files.length === 0) return [];

  const uploadPromises = files.map((file) => {
    const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
    return cloudinary.uploader.upload(base64, { folder: "shaktitools/reviews" });
  });

  const results = await Promise.all(uploadPromises);
  return results.map((r) => r.secure_url);
};

// Add Review
export const addReview = async (req, res) => {
  try {
    const { productId, rating, des } = req.body;

    if (!productId || !rating || !des) {
      return res.status(400).json({
        success: false,
        message: "Product ID, rating and description are required",
      });
    }

    if (rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating must be between 1 and 5",
      });
    }

    const product = await prisma.product.findUnique({
      where: { id: parseInt(productId) },
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const existingReview = await prisma.productReview.findFirst({
      where: { productId: parseInt(productId), userId: req.user.id },
    });
    if (existingReview) {
      return res.status(400).json({
        success: false,
        message: "You have already reviewed this product",
      });
    }

    const hasOrdered = await prisma.orderItem.findFirst({
      where: {
        productId: parseInt(productId),
        order: { userId: req.user.id, status: { in: ["delivered", "shipped", "confirmed"] } },
      },
    });

    // NAYA — images upload karein Cloudinary pe (agar bheji hain)
    const imageUrls = await uploadReviewImages(req.files);

    const review = await prisma.productReview.create({
      data: {
        productId: parseInt(productId),
        userId: req.user.id,
        name: req.user.name,
        rating: parseInt(rating),
        des,
        images: imageUrls,
        isVerified: !!hasOrdered,
      },
    });

    res.status(201).json({ success: true, message: "Review added successfully", review });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Reviews For a Product
export const getProductReviews = async (req, res) => {
  try {
    const { productId } = req.params;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 10);
    const skip = (page - 1) * limit;

    const [reviews, total, ratingStats] = await Promise.all([
      prisma.productReview.findMany({
        where: { productId: parseInt(productId) },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.productReview.count({ where: { productId: parseInt(productId) } }),
      prisma.productReview.aggregate({
        where: { productId: parseInt(productId) },
        _avg: { rating: true },
        _count: { rating: true },
      }),
    ]);

    res.json({
      success: true,
      count: reviews.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      averageRating: ratingStats._avg.rating || 0,
      totalReviews: ratingStats._count.rating,
      reviews, // images already isme hain kyunki Json field hai model mein
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Own Review
export const updateReview = async (req, res) => {
  try {
    const { id } = req.params;
    const { rating, des } = req.body;

    const review = await prisma.productReview.findFirst({
      where: { id: parseInt(id), userId: req.user.id },
    });

    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found" });
    }

    // Agar nayi images bheji hain to upload karein, warna purani rakhein
    let images = review.images;
    if (req.files && req.files.length > 0) {
      images = await uploadReviewImages(req.files);
    }

    const updated = await prisma.productReview.update({
      where: { id: review.id },
      data: {
        ...(rating && { rating: parseInt(rating) }),
        ...(des && { des }),
        images,
      },
    });

    res.json({ success: true, message: "Review updated", review: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Own Review
export const deleteReview = async (req, res) => {
  try {
    const { id } = req.params;

    const review = await prisma.productReview.findFirst({
      where: { id: parseInt(id), userId: req.user.id },
    });

    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found" });
    }

    await prisma.productReview.delete({ where: { id: review.id } });

    res.json({ success: true, message: "Review deleted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — kisi bhi product ke liye manually review add kare
export const addReviewAdmin = async (req, res) => {
  try {
    const { productId, name, rating, des, country, isVerified } = req.body;

    if (!productId || !name || !rating || !des) {
      return res.status(400).json({
        success: false,
        message: "Product ID, name, rating and description are required",
      });
    }

    if (rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating must be between 1 and 5",
      });
    }

    const product = await prisma.product.findUnique({
      where: { id: parseInt(productId) },
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // Agar images bheji hain files ke roop mein
    let imageUrls = [];
    if (req.files && req.files.length > 0) {
      imageUrls = await uploadReviewImages(req.files);
    }

    const review = await prisma.productReview.create({
      data: {
        productId: parseInt(productId),
        userId: null, // admin-created, kisi real user se link nahi
        name,
        country: country || null,
        rating: parseInt(rating),
        des,
        images: imageUrls,
        isVerified: isVerified === "true" || isVerified === true,
      },
    });

    res.status(201).json({ success: true, message: "Review added successfully", review });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};