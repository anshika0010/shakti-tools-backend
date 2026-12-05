import prisma from "../prisma/client.js";
import { getCartFilter, recalculateAndFetchCart, getStockStatus } from "../utils/cartHelpers.js";

const getWishlistFilter = (req) => {
  return req.user ? { userId: req.user.id } : { guestId: req.guestId };
};

// Add To Wishlist
export const addToWishlist = async (req, res) => {
  try {
    const { product: productId, variantId } = req.body;

    if (!productId || !variantId) {
      return res.status(400).json({
        success: false,
        message: "Product ID and Variant ID are required",
      });
    }

    const productExists = await prisma.product.findUnique({
      where: { id: parseInt(productId) },
    });
    if (!productExists) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const variantExists = await prisma.productVariant.findUnique({
      where: { id: parseInt(variantId) },
    });
    if (!variantExists) {
      return res.status(404).json({ success: false, message: "Variant not found" });
    }

    try {
      const wishlist = await prisma.wishlist.create({
        data: {
          ...getWishlistFilter(req),
          productId: parseInt(productId),
          variantId: parseInt(variantId),
        },
        select: {
          id: true,
          productId: true,
          variantId: true,
          createdAt: true,
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              featuredimg: true,
              category: { select: { id: true, name: true } },
              brand: { select: { id: true, name: true, slug: true, logo: true } }, // NAYA
            },
          },
          variant: {
            select: {
              id: true,
              flavour: true,
              size: true,
              price: true,
              discountedPrice: true,
              stockQuantity: true,
              image: true,
              attributes: { // NAYA
                select: {
                  value: true,
                  attribute: { select: { id: true, name: true, unit: true } },
                },
              },
            },
          },
        },
      });

      const wishlistWithStatus = { ...wishlist, stockStatus: getStockStatus(wishlist.variant, 1) };

      return res.status(201).json({
        success: true,
        message: "Product added to wishlist",
        wishlist: wishlistWithStatus,
      });
    } catch (err) {
      if (err.code === "P2002") {
        return res.status(400).json({ success: false, message: "Product already in wishlist" });
      }
      throw err;
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get Wishlist
export const getWishlist = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;
    const filter = getWishlistFilter(req);

    const [wishlist, total] = await Promise.all([
      prisma.wishlist.findMany({
        where: filter,
        select: {
          id: true,
          productId: true,
          variantId: true,
          createdAt: true,
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              featuredimg: true,
              category: { select: { id: true, name: true } },
              brand: { select: { id: true, name: true, slug: true, logo: true } }, // NAYA
            },
          },
          variant: {
            select: {
              id: true,
              flavour: true,
              size: true,
              price: true,
              discountedPrice: true,
              stockQuantity: true,
              image: true,
              attributes: { // NAYA
                select: {
                  value: true,
                  attribute: { select: { id: true, name: true, unit: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.wishlist.count({ where: filter }),
    ]);

    const wishlistWithStatus = wishlist.map((item) => ({
      ...item,
      stockStatus: getStockStatus(item.variant, 1),
    }));

    res.json({
      success: true,
      count: wishlist.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      wishlist: wishlistWithStatus,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Check status — no change needed
export const checkWishlistStatus = async (req, res) => {
  try {
    const { productId } = req.params;
    const exists = await prisma.wishlist.findFirst({
      where: { ...getWishlistFilter(req), productId: parseInt(productId) },
    });
    res.json({ success: true, inWishlist: !!exists });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Remove — no change needed
export const removeWishlist = async (req, res) => {
  try {
    const { productId } = req.params;
    const deleted = await prisma.wishlist.deleteMany({
      where: { ...getWishlistFilter(req), productId: parseInt(productId) },
    });
    if (deleted.count === 0) {
      return res.status(404).json({ success: false, message: "Product not found in wishlist" });
    }
    res.json({ success: true, message: "Product removed from wishlist" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Toggle Wishlist — already correct
export const toggleWishlist = async (req, res) => {
  try {
    const { product: productId, variantId } = req.body;

    if (!productId || !variantId) {
      return res.status(400).json({ success: false, message: "Product ID and Variant ID are required" });
    }

    const filter = getWishlistFilter(req);
    const pid = parseInt(productId);
    const vid = parseInt(variantId);

    const existing = await prisma.wishlist.findFirst({
      where: { ...filter, productId: pid, variantId: vid },
    });

    if (existing) {
      await prisma.wishlist.delete({ where: { id: existing.id } });
      return res.json({ success: true, message: "Product removed from wishlist", inWishlist: false });
    }

    const productExists = await prisma.product.findUnique({ where: { id: pid } });
    if (!productExists) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const variantExists = await prisma.productVariant.findUnique({ where: { id: vid } });
    if (!variantExists) {
      return res.status(404).json({ success: false, message: "Variant not found" });
    }

    await prisma.wishlist.create({
      data: { ...filter, productId: pid, variantId: vid },
    });

    res.json({ success: true, message: "Product added to wishlist", inWishlist: true });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(400).json({ success: false, message: "Product already in wishlist" });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// Move to Cart
export const moveToCart = async (req, res) => {
  try {
    const { productId } = req.params;
    const { quantity = 1, variantId: bodyVariantId } = req.body;
    const pid = parseInt(productId);
    const qty = Number(quantity);

    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ success: false, message: "Quantity must be a positive integer" });
    }

    const wishlistFilter = getWishlistFilter(req);

    const wishlistWhere = { ...wishlistFilter, productId: pid };
    if (bodyVariantId) {
      wishlistWhere.variantId = parseInt(bodyVariantId);
    }

    const wishlistItem = await prisma.wishlist.findFirst({ where: wishlistWhere });

    if (!wishlistItem) {
      return res.status(404).json({ success: false, message: "Product not found in wishlist" });
    }

    const variantId = wishlistItem.variantId;

    if (!variantId) {
      return res.status(400).json({
        success: false,
        message: "This wishlist item is outdated. Please remove it and add the product again.",
      });
    }

    const variantData = await prisma.productVariant.findUnique({ where: { id: variantId } });
    if (!variantData) {
      return res.status(404).json({ success: false, message: "Variant not found" });
    }

    if (variantData.stockQuantity < qty) {
      return res.status(409).json({
        success: false,
        message: `Only ${variantData.stockQuantity} units available`,
      });
    }

    const price = variantData.discountedPrice ?? variantData.price;
    const cartFilter = getCartFilter(req);

    let cart = await prisma.cart.findFirst({ where: cartFilter, include: { items: true } });
    if (!cart) {
      cart = await prisma.cart.create({ data: cartFilter, include: { items: true } });
    }

    const existingItem = cart.items.find((item) => item.variantId === variantId);

    if (existingItem) {
      const newQty = existingItem.quantity + qty;
      if (variantData.stockQuantity < newQty) {
        return res.status(409).json({
          success: false,
          message: `Only ${variantData.stockQuantity} units available`,
        });
      }
      await prisma.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: newQty, price },
      });
    } else {
      await prisma.cartItem.create({
        data: {
          cartId: cart.id,
          productId: pid,
          variantId,
          quantity: qty,
          flavour: variantData.flavour,
          size: variantData.size,
          price,
        },
      });
    }

    await prisma.wishlist.delete({ where: { id: wishlistItem.id } });

    const updatedCart = await recalculateAndFetchCart(cart.id);

    res.json({ success: true, message: "Product moved to cart", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Clear Wishlist — no change needed
export const clearWishlist = async (req, res) => {
  try {
    await prisma.wishlist.deleteMany({ where: getWishlistFilter(req) });
    res.json({ success: true, message: "Wishlist cleared" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};