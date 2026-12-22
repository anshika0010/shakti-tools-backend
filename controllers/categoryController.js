import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";

// Helper — file ko Cloudinary pe upload karke URL deta hai
const uploadToCloudinary = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/categories" });
  return result.secure_url;
};


async function generateUniqueCategorySlug(baseSlug, excludeId = null) {
  let slug = baseSlug;
  let counter = 2;

  while (true) {
    const existing = await prisma.category.findUnique({ where: { slug } });
    if (!existing || existing.id === excludeId) break;
    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  return slug;
}

// Create Category
export const createCategory = async (req, res) => {
  try {
    const { name, parentId, description, seo, slug } = req.body; // NAYA — slug bhi liya

    if (!name) {
      return res.status(400).json({ success: false, message: "Category name is required" });
    }

    if (parentId) {
      const parentExists = await prisma.category.findUnique({ where: { id: parseInt(parentId) } });
      if (!parentExists) {
        return res.status(404).json({ success: false, message: "Parent category not found" });
      }
    }

    let image = null;
    if (req.file) {
      image = await uploadToCloudinary(req.file);
    }

    // NAYA — agar admin ne slug diya hai to wahi use karein, warna name se banaएं
    const baseSlug = (slug && slug.trim() ? slug : name)
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "");
    const finalSlug = await generateUniqueCategorySlug(baseSlug); // NAYA

    const parsedSeo = seo !== undefined ? (typeof seo === "string" ? JSON.parse(seo) : seo) : null;

    const category = await prisma.category.create({
      data: {
        name,
        slug: finalSlug, // NAYA
        image,
        description: description || null,
        seo: parsedSeo,
        parentId: parentId ? parseInt(parentId) : null,
      },
      include: { parent: true, children: true },
    });

    res.status(201).json({ success: true, category });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Update Category
export const updateCategory = async (req, res) => {
  try {
    const { name, parentId, description, seo, slug } = req.body; // NAYA — slug liya
    const categoryId = parseInt(req.params.id);

    const existing = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    if (parentId && parseInt(parentId) === categoryId) {
      return res.status(400).json({ success: false, message: "A category cannot be its own parent" });
    }

    let image = existing.image;
    if (req.file) {
      image = await uploadToCloudinary(req.file);
    }

    const parsedSeo = seo !== undefined ? (typeof seo === "string" ? JSON.parse(seo) : seo) : existing.seo;

    // NAYA — agar admin ne slug diya hai to unique banaके update karein
    let finalSlug = existing.slug;
    if (slug !== undefined && slug.trim()) {
      const newBaseSlug = slug.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
      finalSlug = await generateUniqueCategorySlug(newBaseSlug, categoryId); // NAYA
    } else if (name && name !== existing.name) {
      // agar naam change hua hai lekin slug nahi diya, name se auto-generate karein
      const newBaseSlug = name.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
      finalSlug = await generateUniqueCategorySlug(newBaseSlug, categoryId);
    }

    const category = await prisma.category.update({
      where: { id: categoryId },
      data: {
        name: name || existing.name,
        image,
        description: description !== undefined ? description : existing.description,
        seo: parsedSeo,
        slug: finalSlug, // NAYA
        parentId: parentId !== undefined ? (parentId ? parseInt(parentId) : null) : existing.parentId,
      },
      include: { parent: true, children: true },
    });

    res.json({ success: true, category });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get All Categories — nested (parent → children)
export const getCategories = async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { parentId: null },
      include: {
        children: {
          include: { children: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};



// Get All Categories — flat (dropdown ke liye)
export const getAllCategoriesFlat = async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      include: { parent: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get Single Category
export const getCategory = async (req, res) => {
  try {
    const { identifier } = req.params;

    const where = /^\d+$/.test(identifier)
      ? { id: parseInt(identifier) }
      : { slug: identifier };

    const category = await prisma.category.findUnique({
      where,
      include: { parent: true, children: true },
    });

    if (!category) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    res.json({ success: true, category });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};


// Delete Category
export const deleteCategory = async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);

    const category = await prisma.category.findUnique({
      where: { id: categoryId },
      include: { children: true },
    });

    if (!category) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    if (category.children.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete category with subcategories. Delete or reassign subcategories first.",
      });
    }

    await prisma.category.delete({ where: { id: categoryId } });

    res.json({ success: true, message: "Category deleted successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getAllCategoriesAdmin = async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { parentId: null }, // NAYA — sirf top-level (parent) categories
      include: {
        children: {
          include: {
            children: true, // NAYA — agar 3-level nesting bhi ho (sub-sub-category)
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getCategoryProducts = async (req, res) => {
  try {
    const { identifier } = req.params;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const where = /^\d+$/.test(identifier)
      ? { id: parseInt(identifier) }
      : { slug: identifier };

    const category = await prisma.category.findUnique({ where });
    if (!category) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    const subCategories = await prisma.category.findMany({
      where: { parentId: category.id },
      select: { id: true },
    });
    const categoryIds = [category.id, ...subCategories.map((c) => c.id)];

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where: { categoryId: { in: categoryIds }, status: "active" },
        include: {
          category: true,
          brand: true,
          variants: true,
          reviews: { select: { rating: true } }, // NAYA
        },
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.count({ where: { categoryId: { in: categoryIds }, status: "active" } }),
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
      category,
      count: productsWithRating.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products: productsWithRating,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};