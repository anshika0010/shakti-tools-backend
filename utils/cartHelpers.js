import prisma from "../prisma/client.js";

// User hai to userId se, warna guestId se cart dhoondo
export const getCartFilter = (req) => {
  return req.user ? { userId: req.user.id } : { guestId: req.guestId };
};

// Variant ke stock ke hisaab se status decide karta hai
export function getStockStatus(variant, requestedQty = 1) {
  if (!variant) return "unavailable"; // variant delete ho chuka ho
  if (variant.stockQuantity <= 0) return "out_of_stock";
  if (variant.stockQuantity < requestedQty) return "insufficient_stock"; // jitna chahiye utna nahi
  if (variant.stockQuantity <= 5) return "low_stock"; // kam bacha hai, urgency dikhane ke liye
  return "in_stock";
}

export async function validateCoupon(code, cartTotal, userId, cartItems = []) {
  // NAYA — safety check, crash se bachne ke liए
  if (!code || typeof code !== "string" || !code.trim()) {
    throw new Error("Invalid coupon code");
  }

  const coupon = await prisma.coupon.findUnique({
    where: { code: code.toUpperCase().trim() },
  });

  if (!coupon) throw new Error("Invalid coupon code");
  if (!coupon.isActive) throw new Error("Ye coupon abhi active nahi hai");
  if (coupon.expiresAt && new Date() > coupon.expiresAt)
    throw new Error("Coupon expire ho chuka hai");
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit)
    throw new Error("Coupon ki usage limit khatam ho gayi");

  if (userId) {
    const alreadyUsed = await prisma.couponUsage.findUnique({
      where: { userId_couponId: { userId, couponId: coupon.id } },
    });
    if (alreadyUsed) {
      throw new Error("Aap ye coupon pehle hi use kar chuke hain");
    }
  }

  const hasProductRestriction = coupon.applicableProductIds && coupon.applicableProductIds.length > 0;
  const hasCategoryRestriction = coupon.applicableCategoryIds && coupon.applicableCategoryIds.length > 0;
  const hasBrandRestriction = coupon.applicableBrands && coupon.applicableBrands.length > 0;

  let eligibleItems = cartItems;

  if (hasProductRestriction || hasCategoryRestriction || hasBrandRestriction) {
    const productIds = [...new Set(cartItems.map((item) => item.productId))];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, categoryId: true, brand: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    eligibleItems = cartItems.filter((item) => {
      const product = productMap.get(item.productId);
      if (!product) return false;

      const matchesProduct = hasProductRestriction && coupon.applicableProductIds.includes(item.productId);
      const matchesCategory = hasCategoryRestriction && coupon.applicableCategoryIds.includes(product.categoryId);
      const matchesBrand = hasBrandRestriction && coupon.applicableBrands.includes(product.brand);

      return matchesProduct || matchesCategory || matchesBrand;
    });

    if (eligibleItems.length === 0) {
      throw new Error("Ye coupon aapke cart ke products pe applicable nahi hai");
    }
  }

  const eligibleTotal = eligibleItems.reduce(
    (sum, item) => sum + Number(item.price) * item.quantity,
    0
  );

  const applicableTotal = (hasProductRestriction || hasCategoryRestriction || hasBrandRestriction)
    ? eligibleTotal
    : cartTotal;

  if (coupon.minCartValue && cartTotal < coupon.minCartValue)
    throw new Error(`Ye coupon minimum ₹${coupon.minCartValue} ke cart pe lagu hota hai`);

  let discountAmount = 0;
  if (coupon.discountType === "FIXED") {
    discountAmount = Number(coupon.discountValue);
  } else if (coupon.discountType === "PERCENTAGE") {
    discountAmount = (applicableTotal * Number(coupon.discountValue)) / 100;
    if (coupon.maxDiscount && discountAmount > coupon.maxDiscount) {
      discountAmount = Number(coupon.maxDiscount);
    }
  }

  discountAmount = Math.min(discountAmount, applicableTotal);
  return { coupon, discountAmount };
}

export async function recalculateAndFetchCart(cartId) {
  const items = await prisma.cartItem.findMany({
    where: { cartId },
    include: { variant: true },
  });

  const totalAmount = items.reduce((total, item) => {
    if (item.isFreeItem) return total; // NAYA — free items ko total mein count na karein

    const livePrice = item.variant
      ? Number(item.variant.discountedPrice ?? item.variant.price)
      : Number(item.price);
    return total + livePrice * item.quantity;
  }, 0);

  const cart = await prisma.cart.findUnique({ where: { id: cartId } });

  let discountAmount = 0;
  let couponCode = cart.couponCode;

  if (couponCode) {
    try {
      const result = await validateCoupon(couponCode, totalAmount, cart.userId, items);
      discountAmount = result.discountAmount;
    } catch (err) {
      couponCode = null;
      discountAmount = 0;
    }
  }

  const finalAmount = Math.round((totalAmount - discountAmount) * 100) / 100;

  await prisma.cart.update({
    where: { id: cartId },
    data: { totalAmount, couponCode, discountAmount, finalAmount },
  });

  const updatedCart = await prisma.cart.findUnique({
    where: { id: cartId },
    include: {
      items: {
        select: {
          id: true,
          productId: true,
          variantId: true,
          quantity: true,
          flavour: true,
          size: true,
          price: true,
          isFreeItem: true, // NAYA — response mein bhi confirm karne ke liए
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              featuredimg: true,
              category: { select: { id: true, name: true } },
              brand: { select: { id: true, name: true, slug: true, logo: true } },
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
              attributes: {
                select: {
                  value: true,
                  attribute: { select: { id: true, name: true, unit: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  const itemsWithStatus = updatedCart.items.map((item) => ({
    ...item,
    stockStatus: getStockStatus(item.variant, item.quantity),
  }));

  return { ...updatedCart, items: itemsWithStatus };
}

export async function applyOffers(cartId) {
  const items = await prisma.cartItem.findMany({ where: { cartId } });

  const activeOffers = await prisma.offer.findMany({
    where: { isActive: true },
  });

  for (const offer of activeOffers) {
    const triggerItem = items.find(
      (item) => item.productId === offer.triggerProductId && !item.isFreeItem
    );

    const existingFreeItem = items.find(
      (item) => item.productId === offer.freeProductId && item.isFreeItem
    );

    if (triggerItem && triggerItem.quantity >= offer.triggerQuantity) {

      const timesTriggered = Math.floor(triggerItem.quantity / offer.triggerQuantity);
      const expectedFreeQty = timesTriggered * offer.freeQuantity;

      const freeVariant = await prisma.productVariant.findFirst({
        where: { productId: offer.freeProductId },
      });

      if (!freeVariant) {
        continue;
      }

      if (existingFreeItem) {
        await prisma.cartItem.update({
          where: { id: existingFreeItem.id },
          data: { quantity: expectedFreeQty, price: 0 },
        });
      } else {
        await prisma.cartItem.create({
          data: {
            cartId,
            productId: offer.freeProductId,
            variantId: freeVariant.id,
            quantity: expectedFreeQty,
            price: 0,
            isFreeItem: true,
            flavour: freeVariant.flavour,
            size: freeVariant.size,
          },
        });
      }
    } else if (existingFreeItem) {
      await prisma.cartItem.delete({ where: { id: existingFreeItem.id } });
    }
  }
}

