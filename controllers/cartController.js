import prisma from "../prisma/client.js";
import { getCartFilter, recalculateAndFetchCart, applyOffers } from "../utils/cartHelpers.js";

// Add To Cart
export const addToCart = async (req, res) => {
  try {
    const { product: productId, variantId, quantity = 1 } = req.body;

    if (!productId || !variantId) {
      return res.status(400).json({ success: false, message: "Product ID and Variant ID are required" });
    }

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ success: false, message: "Quantity must be a positive integer" });
    }

    const variant = await prisma.productVariant.findUnique({
      where: { id: parseInt(variantId) },
      include: {
        product: {
          include: { brand: true },
        },
        attributes: { include: { attribute: true } },
      },
    });

    if (!variant || variant.productId !== parseInt(productId)) {
      return res.status(404).json({ success: false, message: "Variant not found" });
    }

    if (variant.stockQuantity < qty) {
      return res.status(409).json({
        success: false,
        message: `Only ${variant.stockQuantity} units available for this variant`,
      });
    }

    const price = variant.discountedPrice ?? variant.price;
    const filter = getCartFilter(req);

    let cart = await prisma.cart.findFirst({ where: filter, include: { items: true } });
    if (!cart) {
      cart = await prisma.cart.create({ data: filter, include: { items: true } });
    }

    const existingItem = cart.items.find(
      (item) => item.variantId === variant.id && !item.isFreeItem // NAYA — free item ko ignore karein
    );

    if (existingItem) {
      const newQty = existingItem.quantity + qty;
      if (variant.stockQuantity < newQty) {
        return res.status(409).json({
          success: false,
          message: `Only ${variant.stockQuantity} units available`,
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
          productId: variant.productId,
          variantId: variant.id,
          quantity: qty,
          flavour: variant.flavour,
          size: variant.size,
          price,
        },
      });
    }

    await applyOffers(cart.id); // NAYA — offer check karke free item add/update karein

    const updatedCart = await recalculateAndFetchCart(cart.id);

    res.status(200).json({ success: true, message: "Product added to cart", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
// Get Cart — no change needed
export const getCart = async (req, res) => {
  try {
    const filter = getCartFilter(req);
    const cart = await prisma.cart.findFirst({ where: filter });

    if (!cart) {
      return res.json({ success: true, cart: { items: [], totalAmount: 0 } });
    }

    // Har GET request pe bhi total recalculate karein — live price ke saath
    const updatedCart = await recalculateAndFetchCart(cart.id);

    res.json({ success: true, cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};



// Update Quantity
export const updateCart = async (req, res) => {
  try {
    const { itemId } = req.params;
    const { quantity } = req.body;

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ success: false, message: "Quantity must be at least 1" });
    }

    const item = await prisma.cartItem.findUnique({
      where: { id: parseInt(itemId) },
      include: { variant: true, product: true, cart: true },
    });

    if (!item) {
      return res.status(404).json({ success: false, message: "Item not found" });
    }

    // NAYA — free item ki quantity user manually change nahi kar sakta
    if (item.isFreeItem) {
      return res.status(400).json({
        success: false,
        message: "This is a free item and cannot be edited directly.",
      });
    }

    if (!item.variant) {
      return res.status(400).json({
        success: false,
        message: "This cart item is outdated. Please remove it and add the product again.",
      });
    }

    if (item.variant.stockQuantity < qty) {
      return res.status(409).json({
        success: false,
        message: `Only ${item.variant.stockQuantity} units available`,
      });
    }

    const livePrice = item.variant.discountedPrice ?? item.variant.price;

    await prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: qty, price: livePrice },
    });

    await applyOffers(item.cartId); // NAYA — offer re-check karein, free item quantity sync ho

    const updatedCart = await recalculateAndFetchCart(item.cartId);

    res.json({ success: true, message: "Cart updated", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Remove Item
export const removeItem = async (req, res) => {
  try {
    const { itemId } = req.params;

    const item = await prisma.cartItem.findUnique({
      where: { id: parseInt(itemId) },
    });

    if (!item) {
      return res.status(404).json({ success: false, message: "Item not found" });
    }

    // NAYA — free item ko user directly delete nahi kar sakta (offer ke sath auto-manage hota hai)
    if (item.isFreeItem) {
      return res.status(400).json({
        success: false,
        message: "This free item is tied to an offer and will be removed automatically if you remove the related product.",
      });
    }

    await prisma.cartItem.delete({ where: { id: item.id } });

    await applyOffers(item.cartId); // NAYA — trigger item hatne ke baad offer re-check, free item bhi hat jaए agar zaroorat na ho

    const updatedCart = await recalculateAndFetchCart(item.cartId);

    res.json({ success: true, message: "Item removed from cart", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Clear Cart — no change needed
export const clearCart = async (req, res) => {
  try {
    const filter = getCartFilter(req);
    const cart = await prisma.cart.findFirst({ where: filter });

    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found" });
    }

    await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    await prisma.cart.update({
      where: { id: cart.id },
      data: { totalAmount: 0, couponCode: null, discountAmount: 0, finalAmount: 0 },
    });

    res.json({ success: true, message: "Cart cleared successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Merge Guest Cart Into User Cart (login ke baad)
export const mergeGuestCart = async (req, res) => {
  try {
    const guestId = req.cookies?.guestId;
    if (!guestId || !req.user) {
      return res.status(400).json({ success: false, message: "Nothing to merge" });
    }

    const guestCart = await prisma.cart.findUnique({
      where: { guestId },
      include: { items: true },
    });

    if (!guestCart || guestCart.items.length === 0) {
      return res.json({ success: true, message: "No guest cart to merge" });
    }

    let userCart = await prisma.cart.findUnique({
      where: { userId: req.user.id },
      include: { items: true },
    });

    if (!userCart) {
      userCart = await prisma.cart.create({
        data: { userId: req.user.id },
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
            variantId: gItem.variantId, // FIX: ye missing tha
            quantity: gItem.quantity,
            flavour: gItem.flavour,
            size: gItem.size,
            price: gItem.price,
          },
        });
      }
    }

    await prisma.cart.delete({ where: { id: guestCart.id } });
    res.clearCookie("guestId");

    const updatedCart = await recalculateAndFetchCart(userCart.id);

    res.json({ success: true, message: "Cart merged", cart: updatedCart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};