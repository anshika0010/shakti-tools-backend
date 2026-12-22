import prisma from "../prisma/client.js";
import { getOrSet, invalidate, getListVersion, bumpListVersion } from "../lib/cache.js";
import { keys } from "../lib/keys.js";
import { getEffectivePricing } from "../utils/productHelpers.js";
// Attributes ko har jagah same shape mein fetch karne ke liye

// Helper — Prisma unique constraint error (P2002) ko friendly 409 response mein badalta hai.
// Returns true agar response bhej diya.
function sendUniqueConstraintError(res, error) {
  if (error?.code !== "P2002") return false;

  const target = [
    ...(Array.isArray(error.meta?.target) ? error.meta.target : [error.meta?.target]),
    error.message,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  let message = "A product with these details already exists.";
  if (target.includes("sku")) {
    message = "This SKU already exists. Please use a different SKU.";
  } else if (target.includes("slug")) {
    message = "A product with this slug already exists. Please change the product name or slug.";
  }

  res.status(409).json({ success: false, message, field: target.includes("sku") ? "sku" : target.includes("slug") ? "slug" : undefined });
  return true;
}

// Helper — unique slug generate karta hai (agar duplicate ho to -2, -3 add karta hai)
async function generateUniqueSlug(baseSlug, excludeId = null) {
  let slug = baseSlug;
  let counter = 2;

  while (true) {
    const existing = await prisma.product.findUnique({ where: { slug } });
    if (!existing || existing.id === excludeId) break;
    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  return slug;
}


const attributeInclude = {
  include: { attribute: true },
  orderBy: { displayOrder: "asc" },
};

// NAYA — brand har jagah same shape mein
const brandSelect = {
  select: { id: true, name: true, slug: true, logo: true },
};

// Incoming attributes ko normalize + dedupe karein
// (@@unique([productId, attributeId]) hai, duplicate aaya to P2002 error aayega)
const normalizeAttributes = (attributes = []) => {
  const seen = new Map();
  attributes.forEach((a, i) => {
    const attributeId = parseInt(a.attributeId);
    if (Number.isNaN(attributeId)) return;
    if (a.value === undefined || a.value === null || String(a.value).trim() === "")
      return;

    seen.set(attributeId, {
      attributeId,
      value: String(a.value).trim(),
      displayOrder: a.displayOrder ?? i,
    });
  });
  return [...seen.values()];
};

// NAYA — slug banane ke liye
const toSlug = (s) =>
  String(s)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// NAYA — tags ko connectOrCreate format mein badlein
const tagConnect = (tags = []) => {
  const seen = new Map();
  tags.forEach((t) => {
    // NAYA — agar object hai to uska name field nikालें, warna string hi use karें
    const rawName = typeof t === "object" && t !== null ? (t.name || t.slug || "") : t;
    const name = String(rawName).trim();
    if (!name) return;
    const slug = toSlug(name);
    if (!slug) return;
    if (!seen.has(slug)) seen.set(slug, { name, slug });
  });
  return [...seen.values()].map((t) => ({
    where: { slug: t.slug },
    create: { name: t.name, slug: t.slug },
  }));
};

import cloudinary from "../config/cloudinary.js";

// Helper — file ko Cloudinary pe upload karke URL deta hai
// Base64 ki jagah stream se bhejte hain (33% kam data), 2 min timeout, aur
// timeout / network error pe 2 baar retry — warna "Request Timeout 499" aata tha.
const streamUpload = (file, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, timeout: 120000 },
      (error, result) => (error ? reject(error) : resolve(result))
    );
    stream.end(file.buffer);
  });

const isRetryableUploadError = (err) =>
  err?.http_code === 499 ||
  err?.name === "TimeoutError" ||
  ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND"].includes(err?.code) ||
  (err?.http_code >= 500 && err?.http_code < 600);

const uploadToCloudinary = async (file, folder = "shaktitools/products", retries = 2) => {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await streamUpload(file, folder);
      return result.secure_url;
    } catch (err) {
      const error = err?.error || err; // cloudinary kabhi { error: {...} } shape mein deta hai
      if (attempt >= retries || !isRetryableUploadError(error)) throw error;
      console.warn(`Cloudinary upload retry ${attempt + 1}/${retries}:`, error.message);
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
};

// Variant image files (req.files.variantImages) upload hote hain in the
// order the client appended them — jo variants array ke index se match
// nahi karta jab sirf kuch variants ki image badli ho. Client `req.body.
// variantImageIndexes` (parallel array, har uploaded file ka target
// variant-index) bhejta hai — usi se sahi variant ko sahi image milti hai.
const resolveVariantImagesByIndex = async (req) => {
  const variantImagesByIndex = {};

  if (!req.files?.variantImages?.length) {
    return variantImagesByIndex;
  }

  const rawIndexes = req.body.variantImageIndexes;
  const variantImageIndexes = typeof rawIndexes === "string" ? JSON.parse(rawIndexes) : rawIndexes || [];

  const uploadedUrls = await Promise.all(req.files.variantImages.map((f) => uploadToCloudinary(f)));

  uploadedUrls.forEach((url, i) => {
    const variantIndex = Number(variantImageIndexes[i]);
    if (Number.isInteger(variantIndex)) {
      variantImagesByIndex[variantIndex] = url;
    }
  });

  return variantImagesByIndex;
};

// Gallery images: client sends the admin's final desired order as JSON in
// untouched images or dumping new ones at the end.
const resolveGalleryImages = async (req, fallbackImages) => {
  const rawLayout = req.body.imagesLayout;

  if (rawLayout === undefined) {
    // Older client, or the gallery wasn't touched — fall back to the
    // previous behaviour instead of losing existing images.
    if (req.files?.images?.length > 0) {
      return Promise.all(req.files.images.map((f) => uploadToCloudinary(f)));
    }
    if (req.body.images) {
      return typeof req.body.images === "string" ? JSON.parse(req.body.images) : req.body.images;
    }
    return fallbackImages;
  }

  const layout = typeof rawLayout === "string" ? JSON.parse(rawLayout) : rawLayout;

  const newUrls = req.files?.images?.length
    ? await Promise.all(req.files.images.map((f) => uploadToCloudinary(f)))
    : [];

  const queue = [...newUrls];

  return layout.map((entry) => (entry === null ? queue.shift() ?? null : entry)).filter(Boolean);
};

export const createProduct = async (req, res) => {
  try {
    const { variants, faqs, category, categoryId, brandId, tags, ...rest } = req.body;
    const allowedFields = [
      "name", "title", "sku", "description", "status",
      "taxRate", "keyBenefits", "howToUse", "safetyInformation",
      "whatToAvoid", "whoShouldUse", "whychooseus",
      "weight", "length", "breadth", "height", "hsnCode",
    ];

    const productData = {};
    for (const key of allowedFields) {
      if (rest[key] !== undefined) {
        productData[key] = rest[key];
      }
    }

    // NAYA — SKU @unique hai: khaali SKU ko "" ki jagah null save karo,
    // warna doosra bina-SKU product "Product_sku_key" unique error dega
    if (productData.sku !== undefined) {
      productData.sku = String(productData.sku).trim() || null;
    }

    if (rest.seo !== undefined) {
      productData.seo = typeof rest.seo === "string" ? JSON.parse(rest.seo) : rest.seo;
    }

    const jsonArrayFields = ["keyBenefits", "howToUse", "safetyInformation", "whatToAvoid", "whoShouldUse", "whychooseus"];
    for (const key of jsonArrayFields) {
      if (productData[key] !== undefined && typeof productData[key] === "string") {
        productData[key] = JSON.parse(productData[key]);
      }
    }

    const booleanFields = ["isFeatured", "isTrending", "isPopular", "isTopRated", "isRecent", "isCombo"];
    for (const key of booleanFields) {
      if (rest[key] !== undefined) {
        productData[key] = rest[key] === "true" || rest[key] === true;
      }
    }

    let featuredimg = rest.featuredimg || null;
    if (req.files?.featuredimg?.[0]) {
      featuredimg = await uploadToCloudinary(req.files.featuredimg[0]);
    }

    const images = await resolveGalleryImages(req, []);
    const variantImagesByIndex = await resolveVariantImagesByIndex(req);

    const parsedVariants = typeof variants === "string" ? JSON.parse(variants) : variants;

    const resolvedCategoryId = category || categoryId;
    if (!resolvedCategoryId) {
      return res.status(400).json({ success: false, message: "Category is required" });
    }
const baseSlug = (productData.name || "product")
  .toLowerCase()
  .trim()
  .replace(/\s+/g, "-")
  .replace(/[^a-z0-9-]/g, "");
productData.slug = await generateUniqueSlug(baseSlug);

    const product = await prisma.$transaction(async (tx) => {
      const parsedTags = typeof tags === "string" ? JSON.parse(tags) : tags;
      const newProduct = await tx.product.create({
        data: {
          ...productData,
          featuredimg,
          images,
          category: { connect: { id: parseInt(resolvedCategoryId) } },
          ...(brandId && { brand: { connect: { id: parseInt(brandId) } } }),
          ...(parsedTags && parsedTags.length > 0 && { tags: { connectOrCreate: tagConnect(parsedTags) } }),
        },
      });

      for (const [index, v] of (parsedVariants || []).entries()) {
        const variant = await tx.productVariant.create({
          data: {
            productId: newProduct.id,
            flavour: v.flavour || null,
            size: v.size,
            price: v.price,
            discountedPrice: v.discountedPrice || null,
            stockQuantity: v.stockQuantity || 0,
            weight: v.weight || 0.1,
            length: v.length || 10,
            breadth: v.breadth || 10,
            height: v.height || 10,
            image: variantImagesByIndex[index] || v.image || null,
          },
        });

        if (v.attributes && v.attributes.length > 0) {
          const cleanAttrs = normalizeAttributes(v.attributes);
          if (cleanAttrs.length > 0) {
            await tx.productAttribute.createMany({
              data: cleanAttrs.map((a) => ({
                variantId: variant.id,
                attributeId: a.attributeId,
                value: a.value,
                displayOrder: a.displayOrder,
              })),
            });
          }
        }
      }

      const parsedFaqs = typeof faqs === "string" ? JSON.parse(faqs) : faqs;
      if (parsedFaqs && parsedFaqs.length > 0) {
        await tx.productFaq.createMany({
          data: parsedFaqs.map((f) => ({
            productId: newProduct.id,
            question: f.question,
            answer: f.answer,
          })),
        });
      }

      return tx.product.findUnique({
        where: { id: newProduct.id },
        include: {
          category: true,
          brand: true,
          variants: {
            include: { attributes: attributeInclude },
          },
          faqs: true,
        },
      });
    },{
  timeout: 20000, // NAYA — 20 seconds (default 5000 se badhाया)
});
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.status(201).json({ success: true, product });
  } catch (error) {
    if (sendUniqueConstraintError(res, error)) return;
    console.error("createProduct:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};


// Admin — sab products
export const getAllProductsAdmin = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    // Optional brand filter: ?brandId=12, or ?brandId=none for products without a brand
    const where = {};
    const brandParam = String(req.query.brandId ?? "").trim();
    if (brandParam === "none") {
      where.brandId = null;
    } else if (brandParam) {
      const brandId = parseInt(brandParam, 10);
      if (!Number.isNaN(brandId)) where.brandId = brandId;
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          category: true,
          brand: brandSelect,
          tags: true,
          variants: { include: { attributes: attributeInclude } },
          faqs: true,
          reviews: true,
        },
        skip,
        take: limit,
      }),
      prisma.product.count({ where }),
    ]);

    res.json({
      success: true,
      count: products.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ---------------------------------------------------------------
// Purani site ke URLs (/product/{sku}/{name}) -> naya slug, 301 redirect ke liye
// GET /api/products/by-sku/:sku?name=Old-Product-Name
// SKU na mile to purane URL ke naam se slug match karne ki koshish (optional ?name=)
// ---------------------------------------------------------------
export const getProductSlugBySku = async (req, res) => {
  try {
    const sku = String(req.params.sku || "").trim();
    if (!sku || sku.length > 100) {
      return res.status(400).json({ success: false, message: "SKU is required" });
    }

    let product = await prisma.product.findUnique({ where: { sku }, select: { slug: true } });

    if (!product && req.query.name) {
      let name = String(req.query.name).slice(0, 300);
      try { name = decodeURIComponent(name); } catch { /* jaisa hai waisa */ }
      const slug = toSlug(name);
      if (slug) {
        product = await prisma.product.findUnique({ where: { slug }, select: { slug: true } });
      }
    }

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, slug: product.slug });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getProduct = async (req, res) => {
  try {
    const product = await prisma.product.findFirst({
      where: { slug: req.params.identifier, status: "active" },
      include: {
        category: true,
        variants: { include: { attributes: attributeInclude } },
        faqs: true,
        reviews: true,
      },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const pricing = getEffectivePricing(product);

    // Safety info sirf wahi jo admin ne daali ho — koi default (purane template ka) text nahi
    res.json({
      success: true,
      product: {
        ...product,
        ...pricing,
        safetyInformation: Array.isArray(product.safetyInformation) ? product.safetyInformation : [],
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


export const getProducts = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const { categoryId, brandId, minPrice, maxPrice, isFeatured, sortBy } = req.query;

    const showAll = req.query.all === "true" && req.user?.role === "admin";

    const where = {
      ...(showAll ? {} : { status: "active" }),
      ...(categoryId && { categoryId: parseInt(categoryId) }),
      ...(brandId && { brandId: parseInt(brandId) }),
      ...(isFeatured === "true" && { isFeatured: true }),
    };

    if (minPrice || maxPrice) {
      where.variants = {
        some: {
          price: {
            ...(minPrice && { gte: parseFloat(minPrice) }),
            ...(maxPrice && { lte: parseFloat(maxPrice) }),
          },
        },
      };
    }

    let orderBy = { createdAt: "desc" };
    if (sortBy === "price_asc") orderBy = { variants: { _count: "asc" } };
    if (sortBy === "name_asc") orderBy = { name: "asc" };
    if (sortBy === "oldest") orderBy = { createdAt: "asc" };

    const runQuery = async () => {
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          orderBy,
          include: {
            category: true,
            brand: true,
            variants: true,
            faqs: true,
            reviews: { select: { rating: true } }, // NAYA — sirf rating chahiए, poора review data nahi (lighter response)
          },
          skip,
          take: limit,
        }),
        prisma.product.count({ where }),
      ]);
      return { products, total };
    };

    let result;
    if (showAll) {
      result = await runQuery();
    } else {
      const v = await getListVersion();
      const q = [
        `v${v}`,
        `p${page}`,
        `l${limit}`,
        `c${categoryId || ""}`,
        `b${brandId || ""}`,
        `min${minPrice || ""}`,
        `max${maxPrice || ""}`,
        `f${isFeatured === "true" ? 1 : 0}`,
        `s${sortBy || "new"}`,
      ].join(":");

      result = await getOrSet(keys.productList(q), 300, runQuery);
    }

    const { products, total } = result;

    // NAYA — har product ke liए avgRating/reviewCount calculate karके add karein, reviews array hataएं (light response)
    const productsWithRating = products.map((product) => {
      const reviews = product.reviews || [];
      const reviewCount = reviews.length;
      const avgRating = reviewCount > 0
        ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
        : 0;

      const { reviews: _omit, ...productWithoutReviews } = product; // NAYA — poora reviews array response se hataएं

      return {
        ...productWithoutReviews,
        avgRating,
        reviewCount,
      };
    });

    res.json({
      success: true,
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

export const updateProduct = async (req, res) => {
  try {
    const { id, variants, faqs, category, categoryId, brandId, tags, slug, ...rest } = req.body; // NAYA — slug add kiya

    const productId = parseInt(req.params.id);

    const allowedFields = [
      "name", "title", "sku", "description", "status",
      "taxRate", "keyBenefits", "howToUse", "safetyInformation",
      "whatToAvoid", "whoShouldUse", "whychooseus",
      "weight", "length", "breadth", "height", "hsnCode",
    ];

    const productData = {};
    for (const key of allowedFields) {
      if (rest[key] !== undefined) {
        productData[key] = rest[key];
      }
    }

    // NAYA — SKU @unique hai: khaali SKU ko "" ki jagah null save karo,
    // warna doosra bina-SKU product "Product_sku_key" unique error dega
    if (productData.sku !== undefined) {
      productData.sku = String(productData.sku).trim() || null;
    }

    if (rest.seo !== undefined) {
      productData.seo = typeof rest.seo === "string" ? JSON.parse(rest.seo) : rest.seo;
    }

    const jsonArrayFields = ["keyBenefits", "howToUse", "safetyInformation", "whatToAvoid", "whoShouldUse", "whychooseus"];
    for (const key of jsonArrayFields) {
      if (productData[key] !== undefined && typeof productData[key] === "string") {
        productData[key] = JSON.parse(productData[key]);
      }
    }

    const booleanFields = ["isFeatured", "isTrending", "isPopular", "isTopRated", "isRecent", "isCombo"];
    for (const key of booleanFields) {
      if (rest[key] !== undefined) {
        productData[key] = rest[key] === "true" || rest[key] === true;
      }
    }

    const existing = await prisma.product.findUnique({ where: { id: productId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // NAYA — agar admin ne slug diya hai to unique banaके update karein
    if (slug !== undefined && slug.trim()) {
      const newBaseSlug = slug
        .toLowerCase()
        .trim()
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9-]/g, "");
      productData.slug = await generateUniqueSlug(newBaseSlug, productId); // NAYA — apni khud ki ID exclude karke
    }

    let featuredimg = existing.featuredimg;
    if (req.files?.featuredimg?.[0]) {
      featuredimg = await uploadToCloudinary(req.files.featuredimg[0]);
    }

    let images = existing.images;
    if (req.files?.images && req.files.images.length > 0) {
      images = await Promise.all(req.files.images.map((f) => uploadToCloudinary(f)));
    }

    let variantImageUrls = [];
    if (req.files?.variantImages && req.files.variantImages.length > 0) {
      variantImageUrls = await Promise.all(req.files.variantImages.map((f) => uploadToCloudinary(f)));
    }

    const variantImagesByIndex = {};
    variantImageUrls.forEach((url, index) => {
      variantImagesByIndex[index] = url;
    });

    const parsedVariants = typeof variants === "string" ? JSON.parse(variants) : variants;
    const resolvedCategoryId = category || categoryId;

    const parsedTags = typeof tags === "string" ? JSON.parse(tags) : tags;
    const parsedFaqs = typeof faqs === "string" ? JSON.parse(faqs) : faqs;

    const product = await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: productId },
        data: {
          ...productData,
          featuredimg,
          images,
          ...(resolvedCategoryId && { category: { connect: { id: parseInt(resolvedCategoryId) } } }),
          ...(brandId !== undefined && {
            brand: brandId ? { connect: { id: parseInt(brandId) } } : { disconnect: true },
          }),
          ...(parsedTags !== undefined && {
            tags: {
              set: [],
              ...(parsedTags.length > 0 && { connectOrCreate: tagConnect(parsedTags) }),
            },
          }),
        },
      });

      if (parsedVariants !== undefined) {
        await tx.productVariant.deleteMany({ where: { productId } });

        for (const [index, v] of parsedVariants.entries()) {
          const variant = await tx.productVariant.create({
            data: {
              productId,
              flavour: v.flavour || null,
              size: v.size,
              price: v.price,
              discountedPrice: v.discountedPrice || null,
              stockQuantity: v.stockQuantity || 0,
              weight: v.weight || 0.1,
              length: v.length || 10,
              breadth: v.breadth || 10,
              height: v.height || 10,
              image: variantImagesByIndex[index] || v.image || null,
            },
          });

          if (v.attributes && v.attributes.length > 0) {
            const cleanAttrs = normalizeAttributes(v.attributes);
            if (cleanAttrs.length > 0) {
              await tx.productAttribute.createMany({
                data: cleanAttrs.map((a) => ({
                  variantId: variant.id,
                  attributeId: a.attributeId,
                  value: a.value,
                  displayOrder: a.displayOrder,
                })),
              });
            }
          }
        }
      }

      if (parsedFaqs !== undefined) {
        await tx.productFaq.deleteMany({ where: { productId } });
        if (parsedFaqs.length > 0) {
          await tx.productFaq.createMany({
            data: parsedFaqs.map((f) => ({
              productId,
              question: f.question,
              answer: f.answer,
            })),
          });
        }
      }

      return tx.product.findUnique({
        where: { id: productId },
        include: {
          category: true,
          brand: true,
          tags: true,
          variants: { include: { attributes: attributeInclude } },
          faqs: true,
        },
      });
    }, {
      timeout: 20000,
    });
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.json({ success: true, product });
  } catch (error) {
    if (sendUniqueConstraintError(res, error)) return;
    console.error("updateProduct:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};


// Delete Product
export const deleteProduct = async (req, res) => {
  try {
    await prisma.product.delete({
      where: { id: parseInt(req.params.id) },
    });
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.json({ success: true, message: "Product deleted successfully" });
  } catch (error) {
    if (error.code === "P2025") {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Top Selling Products 
// Top Selling Products 
// 10 minute ke liye Redis cache — doosri request se seedha Redis se aayega
const loadTopSelling = (limit) =>
  getOrSet(keys.section(`topSelling:${limit}`), 600, async () => {
      // 1) Sirf paid orders ke hisaab se top products
      const topProducts = await prisma.orderItem.groupBy({
        by: ["productId"],
        where: { order: { paymentStatus: "paid" } },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: "desc" } },
        take: limit * 2,
      });

      if (topProducts.length === 0) return [];

      const ids = topProducts.map((t) => t.productId);

      // 2) Saare products EK query mein (pehle 20 alag queries thi)
      //    3) Rating DB mein hi calculate — poore reviews load nahi karne
      const [products, ratings] = await Promise.all([
        prisma.product.findMany({
          where: { id: { in: ids }, status: "active" },
          select: {
            id: true,
            name: true,
            slug: true,
            featuredimg: true,
            status: true,
            category: { select: { id: true, name: true } },
            brand: { select: { id: true, name: true, slug: true } },
            variants: {
              select: {
                id: true,
                flavour: true,
                size: true,
                price: true,
                discountedPrice: true,
                stockQuantity: true,
                image: true,
              },
            },
          },
        }),
        prisma.productReview.groupBy({
          by: ["productId"],
          where: { productId: { in: ids } },
          _avg: { rating: true },
          _count: { _all: true },
        }),
      ]);

      const productMap = new Map(products.map((p) => [p.id, p]));
      const ratingMap = new Map(ratings.map((r) => [r.productId, r]));

      // 4) Bikri wale order mein hi wapas lagao
      return topProducts
        .map((item) => {
          const product = productMap.get(item.productId);
          if (!product) return null;

          const r = ratingMap.get(item.productId);
          return {
            product: {
              ...product,
              avgRating: r?._avg.rating ? Math.round(r._avg.rating * 10) / 10 : 0,
              reviewCount: r?._count._all || 0,
            },
            totalSold: item._sum.quantity,
          };
        })
        .filter(Boolean)
        .slice(0, limit);
    });

export const getTopSellingProducts = async (req, res) => {
  try {
    const limit = Math.min(50, Number(req.query.limit) || 10);
    const data = await loadTopSelling(limit);

    res.json({
      success: true,
      count: data.length,
      topSellingProducts: data,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Listing card ke liye — faqs aur poore reviews ki zarurat nahi hoti
const cardInclude = {
  category: { select: { id: true, name: true, slug: true } },
  brand: { select: { id: true, name: true, slug: true, logo: true } },
  tags: true,
  variants: { orderBy: { price: "asc" } },
  _count: { select: { reviews: true } },
};

const getLimit = (req, fallback = 10) =>
  Math.min(50, Number(req.query.limit) || fallback);

const fetchInOrder = async (rankedIds) => {
  if (rankedIds.length === 0) return [];

  const products = await prisma.product.findMany({
    where: { id: { in: rankedIds }, status: "active" },
    include: cardInclude,
  });

  const map = new Map(products.map((p) => [p.id, p]));
  return rankedIds.map((id) => map.get(id)).filter(Boolean);
};


const SECTION_TTL = 600;   // 10 minute
const SECTION_LIMIT = 12;  // home page slider mein kitne products chahiye

const loadSection = (name, where) =>
  getOrSet(keys.section(name), SECTION_TTL, async () => {
      // Sirf utne products jitne slider mein dikhte hain + light include
      const list = await prisma.product.findMany({
        where,
        include: cardInclude,
        orderBy: { createdAt: "desc" },
        take: SECTION_LIMIT,
      });

      // Rating DB mein hi nikalo — saare reviews load nahi karne
      const ratings = await prisma.productReview.groupBy({
        by: ["productId"],
        where: { productId: { in: list.map((p) => p.id) } },
        _avg: { rating: true },
        _count: { _all: true },
      });
      const ratingMap = new Map(ratings.map((r) => [r.productId, r]));

      return list.map((p) => {
        const r = ratingMap.get(p.id);
        return {
          ...p,
          avgRating: r?._avg.rating ? Math.round(r._avg.rating * 10) / 10 : 0,
          reviewCount: r?._count._all || 0,
        };
      });
    });

const SECTION_WHERE = {
  recent: { isRecent: true, status: "active" },
  featured: { isFeatured: true, status: "active" },
  trending: { isTrending: true, status: "active" },
  topRated: { isTopRated: true, status: "active" },
  popular: { isPopular: true, status: "active" },
  combo: { isCombo: true, status: "active" },
};

const sendSection = async (res, name, where) => {
  try {
    const products = await loadSection(name, where);
    res.json({ success: true, count: products.length, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ---------------------------------------------------------------
// HOME — saare home sections EK request mein (har section apni Redis key se)
// GET /api/products/home
// ---------------------------------------------------------------
export const getHomeProducts = async (req, res) => {
  try {
    const names = Object.keys(SECTION_WHERE);
    const [topSelling, ...lists] = await Promise.all([
      loadTopSelling(SECTION_LIMIT),
      ...names.map((n) => loadSection(n, SECTION_WHERE[n])),
    ]);

    const sections = Object.fromEntries(names.map((n, i) => [n, lists[i]]));
    // Top selling ko bhi baaki sections jaisa flat products array bana do
    sections.topSelling = topSelling.map((t) => ({ ...t.product, totalSold: t.totalSold }));

    res.json({ success: true, sections });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 1. RECENTLY ADDED
export const getRecentProducts = (req, res) =>
  sendSection(res, "recent", { isRecent: true, status: "active" });

// 2. FEATURED — admin ne manually chune hue
export const getFeaturedProducts = (req, res) =>
  sendSection(res, "featured", { isFeatured: true, status: "active" });

// 3. TRENDING
export const getTrendingProducts = (req, res) =>
  sendSection(res, "trending", { isTrending: true, status: "active" });

// 4. TOP RATED
export const getTopRatedProducts = (req, res) =>
  sendSection(res, "topRated", { isTopRated: true, status: "active" });

// 5. POPULAR
export const getPopularProducts = (req, res) =>
  sendSection(res, "popular", { isPopular: true, status: "active" });


export const toggleFeatured = async (req, res) => {
  try {
    const { isFeatured } = req.body;

    if (typeof isFeatured !== "boolean") {
      return res
        .status(400)
        .json({ success: false, message: "isFeatured true/false hona chahiye" });
    }

    const product = await prisma.product.update({
      where: { id: parseInt(req.params.id) },
      data: { isFeatured },
      select: { id: true, name: true, slug: true, isFeatured: true },
    });
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.json({ success: true, product });
  } catch (error) {
    if (error.code === "P2025") {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};


const VALID_SECTIONS = ["isFeatured", "isTrending", "isPopular", "isTopRated", "isRecent", "isCombo"];

// Admin — kisi bhi section (featured/trending/popular/top-rated/recent) ka flag toggle kare
export const toggleProductSection = async (req, res) => {
  try {
    const { section } = req.params; // jaise "featured", "trending"
    const fieldName = `is${section.charAt(0).toUpperCase()}${section.slice(1)}`; // "featured" → "isFeatured"

    if (!VALID_SECTIONS.includes(fieldName)) {
      return res.status(400).json({
        success: false,
        message: `Invalid section. Must be one of: featured, trending, popular, topRated, recent, combo`,
      });
    }

    const product = await prisma.product.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { [fieldName]: !product[fieldName] },
    });
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.json({ success: true, message: `${fieldName} toggled`, product: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// NAYA — Admin: SKU already kisi aur product ka hai ya nahi (exact match)
// GET /api/products/check-sku?sku=ABC-001&excludeId=12
export const checkSkuExists = async (req, res) => {
  try {
    const sku = String(req.query.sku || "").trim();
    const excludeId = parseInt(req.query.excludeId, 10);

    if (!sku) {
      return res.json({ success: true, exists: false });
    }

    const product = await prisma.product.findFirst({
      where: {
        sku: { equals: sku, mode: "insensitive" },
        ...(Number.isNaN(excludeId) ? {} : { id: { not: excludeId } }),
      },
      select: { id: true, name: true, sku: true },
    });

    res.json({ success: true, exists: Boolean(product), product: product || null });
  } catch (error) {
    console.error("checkSkuExists:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Product Search — public, naam/description/SKU se search
export const searchProducts = async (req, res) => {
  try {
    const { q, brandId, categoryId } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    if (!q || q.trim().length === 0) {
      return res.status(400).json({ success: false, message: "Search query is required" });
    }

    const searchTerm = q.trim();

    // NAYA — admin sab products search kare, warna sirf active
    const showAll = req.query.all === "true" && req.user?.role === "admin";

    const where = {
      ...(showAll ? {} : { status: "active" }), // NAYA
      OR: [
        { name: { contains: searchTerm, mode: "insensitive" } },
        { title: { contains: searchTerm, mode: "insensitive" } },
        { description: { contains: searchTerm, mode: "insensitive" } },
        { sku: { contains: searchTerm, mode: "insensitive" } },
        { category: { name: { contains: searchTerm, mode: "insensitive" } } },
        { brand: { name: { contains: searchTerm, mode: "insensitive" } } },
      ],
      ...(brandId === "none"
        ? { brandId: null }
        : brandId && { brandId: parseInt(brandId) }),
      ...(categoryId && { categoryId: parseInt(categoryId) }),
    };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        // Matches getAllProductsAdmin's include — this endpoint feeds the
        // same admin edit form, so a product found via search must carry
        // the same variant attributes/tags/faqs or the form silently
        // shows them as empty even though they're saved.
        include: {
          category: true,
          brand: true,
          tags: true,
          variants: { include: { attributes: attributeInclude } },
          faqs: true,
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.product.count({ where }),
    ]);

    res.json({
      success: true,
      query: searchTerm,
      count: products.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


export const getRelatedProducts = async (req, res) => {
  try {
    const { identifier } = req.params;
    const limit = Math.min(20, Number(req.query.limit) || 8);

    const where = /^\d+$/.test(identifier)
      ? { id: parseInt(identifier) }
      : { slug: identifier };

    const currentProduct = await prisma.product.findUnique({
      where,
      select: { id: true, categoryId: true, brandId: true },
    });

    if (!currentProduct) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    let relatedProducts = await prisma.product.findMany({
      where: {
        id: { not: currentProduct.id },
        status: "active",
        categoryId: currentProduct.categoryId,
        ...(currentProduct.brandId && { brandId: currentProduct.brandId }),
      },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        brand: { select: { id: true, name: true, slug: true, logo: true } },
        variants: { orderBy: { price: "asc" } },
        reviews: { select: { rating: true } }, // NAYA
      },
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    if (relatedProducts.length < limit) {
      const existingIds = relatedProducts.map((p) => p.id);
      const additionalProducts = await prisma.product.findMany({
        where: {
          id: { not: currentProduct.id, notIn: existingIds },
          status: "active",
          categoryId: currentProduct.categoryId,
        },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          brand: { select: { id: true, name: true, slug: true, logo: true } },
          variants: { orderBy: { price: "asc" } },
          reviews: { select: { rating: true } }, // NAYA
        },
        take: limit - relatedProducts.length,
        orderBy: { createdAt: "desc" },
      });
      relatedProducts = [...relatedProducts, ...additionalProducts];
    }

    // NAYA — har product ke liए avgRating/reviewCount calculate karein
    const productsWithRating = relatedProducts.map((product) => {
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
      count: productsWithRating.length,
      products: productsWithRating,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Toggle Product Status — active/inactive
export const toggleProductStatus = async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: parseInt(req.params.id) },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const newStatus = product.status === "active" ? "inactive" : "active";

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { status: newStatus },
    });

    res.json({
      success: true,
      message: `Product marked as ${newStatus}`,
      product: updated,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Product Status (Admin) — active/inactive
export const updateProductStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be 'active' or 'inactive'" });
    }

    const product = await prisma.product.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { status },
    });
 await invalidate(...keys.allSections());
 await bumpListVersion();
    res.json({ success: true, message: `Product status updated to ${status}`, product: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getComboProducts = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const where = { isCombo: true, status: "active" };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: { category: true, brand: true, variants: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.product.count({ where }),
    ]);

    res.json({
      success: true,
      count: products.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const filterProducts = async (req, res) => {
  try {
    const { sortBy, inStock } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);

    const where = {
      status: "active",
      ...(inStock === "true" && {
        variants: { some: { stockQuantity: { gt: 0 } } },
      }),
    };

    // NAYA — saare matching products fetch karein (sorting ke liए zaroorī hai, kyunki JS mein sort karna hai)
    const allProducts = await prisma.product.findMany({
      where,
      include: {
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true, logo: true } },
        variants: true,
        reviews: { select: { rating: true } },
      },
    });

    // NAYA — har product ke liए computed fields nikalein
    const enriched = allProducts.map((product) => {
      const variants = product.variants || [];
      const lowestPrice = variants.length > 0
        ? Math.min(...variants.map((v) => Number(v.discountedPrice ?? v.price)))
        : 0;

      const maxDiscountPercent = variants.length > 0
        ? Math.max(
            ...variants.map((v) => {
              const original = Number(v.price);
              const discounted = Number(v.discountedPrice ?? v.price);
              if (original <= 0) return 0;
              return Math.round(((original - discounted) / original) * 100);
            })
          )
        : 0;

      const totalStock = variants.reduce((sum, v) => sum + v.stockQuantity, 0);

      const avgRating = product.reviews.length > 0
        ? product.reviews.reduce((sum, r) => sum + r.rating, 0) / product.reviews.length
        : 0;

      return {
        ...product,
        _lowestPrice: lowestPrice,       // internal, sort ke liए
        _maxDiscountPercent: maxDiscountPercent,
        _totalStock: totalStock,
        _avgRating: avgRating,
      };
    });

    // NAYA — sorting apply karein
    let sorted = enriched;
    switch (sortBy) {
      case "price_low_high":
        sorted = enriched.sort((a, b) => a._lowestPrice - b._lowestPrice);
        break;
      case "price_high_low":
        sorted = enriched.sort((a, b) => b._lowestPrice - a._lowestPrice);
        break;
      case "most_discount":
        sorted = enriched.sort((a, b) => b._maxDiscountPercent - a._maxDiscountPercent);
        break;
      case "stock":
        sorted = enriched.sort((a, b) => b._totalStock - a._totalStock);
        break;
      case "rating":
        sorted = enriched.sort((a, b) => b._avgRating - a._avgRating);
        break;
      default:
        sorted = enriched.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    // NAYA — pagination manually apply karein (kyunki sab fetch kiya tha)
    const total = sorted.length;
    const startIndex = (page - 1) * limit;
    const paginated = sorted.slice(startIndex, startIndex + limit);

    // NAYA — internal fields (underscore wale) clean karके response mein bhejें
    const cleanProducts = paginated.map(({ _lowestPrice, _maxDiscountPercent, _totalStock, _avgRating, reviews, ...rest }) => ({
      ...rest,
      lowestPrice: _lowestPrice,
      discountPercent: _maxDiscountPercent,
      totalStock: _totalStock,
      avgRating: Math.round(_avgRating * 10) / 10, // 1 decimal
      reviewCount: reviews.length,
    }));

    res.json({
      success: true,
      count: cleanProducts.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      sortBy: sortBy || "newest",
      products: cleanProducts,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};