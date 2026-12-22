import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";


const toSlug = (s) =>
  String(s)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");


// Helper 
const uploadToCloudinary = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/brands" });
  return result.secure_url;
};

export const createBrand = async (req, res) => {
  try {
    const { name, description, isActive, bgColor, seo } = req.body; // NAYA — seo liya

    if (!name) {
      return res.status(400).json({ success: false, message: "Brand name is required" });
    }

    let logo = null;
    if (req.file) {
      logo = await uploadToCloudinary(req.file);
    }

    const slug = name.toLowerCase().trim().replace(/\s+/g, "-");

    // NAYA — seo parse karein
    const parsedSeo = seo !== undefined ? (typeof seo === "string" ? JSON.parse(seo) : seo) : null;

    const brand = await prisma.brand.create({
      data: {
        name,
        slug,
        logo,
        description: description || null,
        bgColor: bgColor || null,
        seo: parsedSeo, // NAYA
        isActive: isActive === "true" || isActive === true || isActive === undefined,
      },
    });

    res.status(201).json({ success: true, brand });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateBrand = async (req, res) => {
  try {
    const { name, description, isActive, bgColor, seo } = req.body; // NAYA — seo liya

    const existing = await prisma.brand.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Brand not found" });
    }

    let logo = existing.logo;
    if (req.file) {
      logo = await uploadToCloudinary(req.file);
    }

    // NAYA — seo parse karein
    const parsedSeo = seo !== undefined ? (typeof seo === "string" ? JSON.parse(seo) : seo) : existing.seo;

    const brand = await prisma.brand.update({
      where: { id: existing.id },
      data: {
        name: name || existing.name,
        logo,
        description: description !== undefined ? description : existing.description,
        bgColor: bgColor !== undefined ? (bgColor || null) : existing.bgColor,
        seo: parsedSeo, // NAYA
        isActive: isActive !== undefined ? (isActive === "true" || isActive === true) : existing.isActive,
      },
    });

    res.json({ success: true, brand });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
// Get all brands — public
// ?all=true (admin) se inactive brands bhi aayenge
export const getBrands = async (req, res) => {
  try {
    const showAll = req.query.all === "true" && req.user?.role === "admin";

    const brands = await prisma.brand.findMany({
      where: showAll ? {} : { isActive: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      include: {
        _count: { select: { products: true } },
      },
    });

    res.json({ success: true, count: brands.length, brands });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Single brand — id ya slug dono se chalega (brand page ke liye)
export const getBrand = async (req, res) => {
  try {
    const { identifier } = req.params;

    const where = /^\d+$/.test(identifier)
      ? { id: parseInt(identifier) }
      : { slug: identifier };

    const brand = await prisma.brand.findUnique({
      where,
      include: {
        _count: { select: { products: true } },
      },
    });

    if (!brand) {
      return res
        .status(404)
        .json({ success: false, message: "Brand not found" });
    }

    res.json({ success: true, brand });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


export const deleteBrand = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const productCount = await prisma.product.count({
      where: { brandId: id },
    });

    if (productCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Is brand ke ${productCount} products hain. Pehle unka brand badlein, ya brand ko isActive: false kar dein.`,
      });
    }

    await prisma.brand.delete({ where: { id } });

    res.json({ success: true, message: "Brand deleted successfully" });
  } catch (error) {
    if (error.code === "P2025") {
      return res
        .status(404)
        .json({ success: false, message: "Brand not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Brands — Admin (active + inactive )
export const getAllBrandsAdmin = async (req, res) => {
  try {
    const brands = await prisma.brand.findMany({
      orderBy: { displayOrder: "asc" },
    });
    res.json({ success: true, count: brands.length, brands });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


// Get Products By Brand (slug se) — Public, "Shop by Brand"
export const getBrandProducts = async (req, res) => {
  try {
    const { slug } = req.params;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const brand = await prisma.brand.findUnique({ where: { slug } });

    if (!brand) {
      return res.status(404).json({ success: false, message: "Brand not found" });
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where: { brandId: brand.id, status: "active" },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          variants: true,
          reviews: { select: { rating: true } }, // NAYA
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.product.count({ where: { brandId: brand.id, status: "active" } }),
    ]);

    // NAYA — har product ke liए avgRating/reviewCount calculate karein
    const productsWithRating = products.map((product) => {
      const reviews = product.reviews || [];
      const reviewCount = reviews.length;
      const avgRating = reviewCount > 0
        ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
        : 0;

      const { reviews: _omit, ...productWithoutReviews } = product;

      return {
        ...productWithoutReviews,
        avgRating,
        reviewCount,
      };
    });

    res.json({
      success: true,
      brand,
      count: productsWithRating.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products: productsWithRating,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};