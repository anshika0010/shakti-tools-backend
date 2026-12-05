// controllers/paymentController.js
import crypto from "crypto";
import razorpay from "../config/razorpay.js";
import prisma from "../prisma/client.js";
import { recalculateAndFetchCart } from "../utils/cartHelpers.js";
import { validateCoupon } from "../utils/cartHelpers.js";

const generateOrderNumber = () => {
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.floor(1000 + Math.random() * 9000);
  return `ORD${timestamp}${random}`;
};

// Step A — Checkout click hote hi: Razorpay order + DB order (pending) dono bante hain
const COD_ADVANCE_PERCENTAGE = 17;
const COD_EXTRA_CHARGE = 49;

export const createRazorpayOrder = async (req, res) => {
  try {
    const { addressId, paymentMethod } = req.body;
    const userId = req.user.id;

    if (!addressId) {
      return res.status(400).json({ success: false, message: "Address is required" });
    }

    const address = await prisma.address.findFirst({
      where: { id: parseInt(addressId), userId },
    });
    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    const cart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: { include: { product: true, variant: true } } },
    });

    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ success: false, message: "Your cart is empty" });
    }

    for (const item of cart.items) {
      if (!item.variantId || !item.variant) {
        return res.status(400).json({ success: false, message: `${item.product.name} ka flavour/size select karein` });
      }
      if (item.variant.stockQuantity < item.quantity) {
        return res.status(409).json({
          success: false,
          message: `${item.product.name} (${item.variant.flavour} - ${item.variant.size}) me sirf ${item.variant.stockQuantity} units bache hain`,
        });
      }
    }

    // NAYA — fresh cart (live prices + revalidated coupon) lein, stale data se bachne ke liए
    const freshCart = await recalculateAndFetchCart(cart.id);

   const subtotal = freshCart.items.reduce((sum, item) => {
  if (item.isFreeItem) return sum; 
  const unitPrice = Number(item.variant.discountedPrice ?? item.variant.price);
  return sum + unitPrice * item.quantity;
}, 0);

    const discountAmount = Number(freshCart.discountAmount) || 0; 
    const isCOD = paymentMethod === "COD";

    const shippingCost = isCOD ? COD_EXTRA_CHARGE : 0;
    const totalAmount = subtotal + shippingCost - discountAmount;

    const advanceAmount = isCOD
      ? Math.round((totalAmount * COD_ADVANCE_PERCENTAGE) / 100 * 100) / 100
      : totalAmount;
    const remainingAmount = isCOD ? Math.round((totalAmount - advanceAmount) * 100) / 100 : 0;

    if (advanceAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid order amount" });
    }

    const razorpayOrder = await razorpay.orders.create({
      amount: Math.round(advanceAmount * 100),
      currency: "INR",
      receipt: `rcpt_${Date.now()}`,
    });

    const dbOrder = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(),
          userId,
          addressId: address.id,
          source: "cart",
          shippingFullName: address.fullName,
          shippingMobile: address.mobile,
          shippingAddressLine1: address.addressLine1,
          shippingAddressLine2: address.addressLine2,
          shippingLandmark: address.landmark,
          shippingCity: address.city,
          shippingState: address.state,
          shippingCountry: address.country,
          shippingPincode: address.pincode,
          shippingAddressType: address.addressType,
          subtotal,
          shippingCost,
          couponCode: freshCart.couponCode || null, // NAYA — fresh coupon
          discountAmount,
          totalAmount,
          advanceAmount,
          remainingAmount,
          paymentMethod: isCOD ? "COD" : "Razorpay",
          paymentStatus: "pending",
          status: "pending",
          razorpayOrderId: razorpayOrder.id,
        },
      });

      for (const item of cart.items) {
        await tx.orderItem.create({
          data: {
            orderId: newOrder.id,
            productId: item.productId,
            variantId: item.variantId,
            productName: item.product.name,
            flavour: item.variant.flavour,
            size: item.variant.size,
            quantity: item.quantity,
            priceAtPurchase: Number(item.variant.discountedPrice ?? item.variant.price),
          },
        });
      }

      return newOrder;
    });

    res.json({
      success: true,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      key: process.env.RAZORPAY_KEY_ID,
      addressId,
      orderNumber: dbOrder.orderNumber,
      isCOD,
      subtotal,
      codCharge: shippingCost,
      totalAmount,
      advanceAmount,
      remainingAmount,
    });
  } catch (error) {
    console.error("createRazorpayOrder:", error?.error ?? error);
    res.status(500).json({ success: false, message: "Payment could not be started. Please try again." , debug: error?.error || error?.message || String(error),});
  }
};

// Step B — Payment Verify Karein — WAHI order UPDATE hoga, naya nahi banega
export const verifyPaymentAndPlaceOrder = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: "Payment details missing" });
    }

    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    const signatureValid =
      expectedSignature.length === razorpay_signature.length &&
      crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(razorpay_signature));

    if (!signatureValid) {
      return res.status(400).json({ success: false, message: "Payment verification failed. Invalid signature." });
    }

    const userId = req.user.id;

    const existingOrder = await prisma.order.findUnique({
      where: { razorpayOrderId: razorpay_order_id },
      include: { items: true, address: true },
    });

    if (!existingOrder || existingOrder.userId !== userId) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // NAYA — "already paid" check ab dono status ke liye
    if (existingOrder.paymentStatus === "paid" || existingOrder.paymentStatus === "partial_paid") {
      return res.status(200).json({ success: true, message: "Order already placed", order: existingOrder });
    }

    const payment = await razorpay.payments.fetch(razorpay_payment_id);

    if (payment.order_id !== razorpay_order_id) {
      return res.status(400).json({ success: false, message: "Payment does not belong to this order" });
    }

    if (payment.status !== "captured") {
      return res.status(400).json({ success: false, message: `Payment not captured yet (status: ${payment.status})` });
    }

    // NAYA — totalAmount ki jagah advanceAmount se match karein
    const expectedPaise = Math.round(Number(existingOrder.advanceAmount) * 100);
    if (payment.amount !== expectedPaise) {
      console.error("AMOUNT MISMATCH", { userId, paid: payment.amount, expected: expectedPaise, razorpay_payment_id });
      return res.status(400).json({ success: false, message: "Payment amount mismatch. Please contact support." });
    }

    const order = await prisma.$transaction(async (tx) => {
      for (const item of existingOrder.items) {
        const updated = await tx.productVariant.updateMany({
          where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
          data: { stockQuantity: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new Error(`OUT_OF_STOCK:${item.productName}`);
        }
      }

      const updatedOrder = await tx.order.update({
        where: { id: existingOrder.id },
        data: {
          // NAYA — COD hai to partial_paid, warna poora paid
          paymentStatus: existingOrder.paymentMethod === "COD" ? "partial_paid" : "paid",
          status: "confirmed",
          razorpayPaymentId: razorpay_payment_id,
        },
      });

      if (existingOrder.couponCode) {
        await tx.coupon.updateMany({
          where: { code: existingOrder.couponCode },
          data: { usedCount: { increment: 1 } },
        });
      }

      if (existingOrder.source === "cart") {
        const cart = await tx.cart.findUnique({ where: { userId } });
        if (cart) {
          await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
          await tx.cart.update({
            where: { id: cart.id },
            data: { totalAmount: 0, couponCode: null, discountAmount: 0, finalAmount: 0 },
          });
        }
      }

      return updatedOrder;
    });

    const fullOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true, address: true },
    });

    res.status(201).json({ success: true, message: "Payment verified and order placed successfully", order: fullOrder });
  } catch (error) {
    console.error("verifyPaymentAndPlaceOrder:", error);

    if (error?.message?.startsWith("OUT_OF_STOCK:")) {
      return res.status(409).json({ success: false, message: `${error.message.replace("OUT_OF_STOCK:", "")} is out of stock` });
    }

    res.status(500).json({
      success: false,
      message: `Order could not be completed. Payment ID: ${req.body?.razorpay_payment_id} — please contact support.`,
    });
  }
};

// agar top pe already defined hai to dobara mat likhें

// Buy Now — Cart bypass karke seedha ek product se order + payment start karta hai
export const buyNow = async (req, res) => {
  try {
    const { productId, variantId, quantity = 1, addressId, paymentMethod, couponCode } = req.body; 
    const userId = req.user.id;

    if (!productId || !variantId || !addressId) {
      return res.status(400).json({
        success: false,
        message: "Product ID, Variant ID and Address ID are required",
      });
    }

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ success: false, message: "Quantity must be a positive integer" });
    }

    const address = await prisma.address.findFirst({
      where: { id: parseInt(addressId), userId },
    });
    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    const variant = await prisma.productVariant.findUnique({
      where: { id: parseInt(variantId) },
      include: { product: true },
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

    const unitPrice = Number(variant.discountedPrice ?? variant.price);
    const subtotal = unitPrice * qty;

    let discountAmount = 0;
    let appliedCouponCode = null;
    if (couponCode) {
      try {
        const cartItemLike = [{
          productId: variant.productId,
          price: unitPrice,
          quantity: qty,
        }];
        const result = await validateCoupon(couponCode, subtotal, userId, cartItemLike);
        discountAmount = result.discountAmount;
        appliedCouponCode = result.coupon.code;
      } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
      }
    }

    const isCOD = paymentMethod === "COD";
    const shippingCost = isCOD ? COD_EXTRA_CHARGE : 0;

    const totalAmount = subtotal + shippingCost - discountAmount; // NAYA — discount subtract kiya

    if (totalAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid order amount" });
    }

    const advanceAmount = isCOD
      ? Math.round((totalAmount * COD_ADVANCE_PERCENTAGE) / 100 * 100) / 100
      : totalAmount;
    const remainingAmount = isCOD ? Math.round((totalAmount - advanceAmount) * 100) / 100 : 0;

    if (advanceAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid order amount" });
    }

    const razorpayOrder = await razorpay.orders.create({
      amount: Math.round(advanceAmount * 100),
      currency: "INR",
      receipt: `rcpt_buynow_${Date.now()}`,
    });

    const dbOrder = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(),
          userId,
          addressId: address.id,
          source: "buy_now",
          shippingFullName: address.fullName,
          shippingMobile: address.mobile,
          shippingAddressLine1: address.addressLine1,
          shippingAddressLine2: address.addressLine2,
          shippingLandmark: address.landmark,
          shippingCity: address.city,
          shippingState: address.state,
          shippingCountry: address.country,
          shippingPincode: address.pincode,
          shippingAddressType: address.addressType,
          subtotal,
          shippingCost,
          couponCode: appliedCouponCode, // NAYA
          discountAmount, // NAYA
          totalAmount,
          advanceAmount,
          remainingAmount,
          paymentMethod: isCOD ? "COD" : "Razorpay",
          paymentStatus: "pending",
          status: "pending",
          razorpayOrderId: razorpayOrder.id,
        },
      });

      await tx.orderItem.create({
        data: {
          orderId: newOrder.id,
          productId: variant.productId,
          variantId: variant.id,
          productName: variant.product.name,
          flavour: variant.flavour,
          size: variant.size,
          quantity: qty,
          priceAtPurchase: unitPrice,
        },
      });

      // NAYA — coupon usage count badhaएं
      if (appliedCouponCode) {
        await tx.coupon.updateMany({
          where: { code: appliedCouponCode },
          data: { usedCount: { increment: 1 } },
        });
      }

      return newOrder;
    });

    res.json({
      success: true,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      key: process.env.RAZORPAY_KEY_ID,
      orderNumber: dbOrder.orderNumber,
      addressId,
      isCOD,
      subtotal,
      codCharge: shippingCost,
      discountAmount, // NAYA
      couponCode: appliedCouponCode, // NAYA
      totalAmount,
      advanceAmount,
      remainingAmount,
    });
  } catch (error) {
    console.error("buyNow:", error?.error ?? error);
    res.status(500).json({ success: false, message: "Payment could not be started. Please try again." });
  }
};

// Webhook — background confirmation
export const razorpayWebhook = async (req, res) => {
  try {
    const webhookSignature = req.headers["x-razorpay-signature"];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    // NAYA — req.body ab raw Buffer hai, seedha usी pe HMAC calculate karein
    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(req.body)
      .digest("hex");

    if (expectedSignature !== webhookSignature) {
      return res.status(400).json({ success: false, message: "Invalid webhook signature" });
    }

    // NAYA — signature verify hone ke baad, manually JSON parse karein
    const payload = JSON.parse(req.body.toString());
    const event = payload.event;

    if (event === "payment.captured") {
      const payment = payload.payload.payment.entity;
      const order = await prisma.order.findFirst({ where: { razorpayOrderId: payment.order_id } });

      if (order && order.paymentStatus !== "paid") {
        await prisma.order.update({
          where: { id: order.id },
          data: { paymentStatus: "paid", status: "confirmed", razorpayPaymentId: payment.id },
        });
      }
    }

    if (event === "payment.failed") {
      const payment = payload.payload.payment.entity;
      const order = await prisma.order.findFirst({ where: { razorpayOrderId: payment.order_id } });

      if (order && order.paymentStatus !== "paid") {
        await prisma.order.update({
          where: { id: order.id },
          data: { paymentStatus: "failed" },
        });
      }
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error("razorpayWebhook error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const checkRazorpayOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!orderId) {
      return res.status(400).json({ success: false, message: "Razorpay Order ID is required" });
    }

    const order = await razorpay.orders.fetch(orderId);

    return res.status(200).json({
      success: true,
      order: {
        id: order.id,
        status: order.status,
        attempts: order.attempts,
        amount: order.amount,
        amount_paid: order.amount_paid,
        amount_due: order.amount_due,
        currency: order.currency,
      },
    });
  } catch (error) {
    console.error("CHECK RAZORPAY ORDER ERROR:", error?.error ?? error);
    return res.status(500).json({ success: false, message: "Unable to fetch Razorpay order status" });
  }
};

// controllers/paymentController.js mein add karein
export const syncOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params; // apna internal Order.id

    const order = await prisma.order.findUnique({
      where: { id: parseInt(orderId) },
      include: { items: true },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.paymentStatus === "paid") {
      return res.json({ success: true, message: "Already paid", order });
    }

    if (!order.razorpayOrderId) {
      return res.status(400).json({ success: false, message: "No Razorpay order linked" });
    }

    // Razorpay se actual payment status fetch karein
    const razorpayOrder = await razorpay.orders.fetch(order.razorpayOrderId);
    const payments = await razorpay.orders.fetchPayments(order.razorpayOrderId);

    const capturedPayment = payments.items.find((p) => p.status === "captured");

    if (!capturedPayment) {
      return res.json({
        success: true,
        message: "No captured payment found on Razorpay for this order",
        razorpayStatus: razorpayOrder.status,
      });
    }

    // Payment mil gaya — order ko confirm karein aur stock kam karein
    const updatedOrder = await prisma.$transaction(async (tx) => {
      for (const item of order.items) {
        if (item.variantId) {
          await tx.productVariant.updateMany({
            where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
            data: { stockQuantity: { decrement: item.quantity } },
          });
        }
      }

      return tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "paid",
          status: "confirmed",
          razorpayPaymentId: capturedPayment.id,
        },
      });
    });

    res.json({ success: true, message: "Order synced and confirmed", order: updatedOrder });
  } catch (error) {
    console.error("syncOrderStatus:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};


// Bulk Sync — saare pending orders ko Razorpay se check karke update karta hai
export const syncAllPendingOrders = async (req, res) => {
  try {
    const pendingOrders = await prisma.order.findMany({
      where: {
        paymentStatus: "pending",
        razorpayOrderId: { not: null },
      },
      include: { items: true },
    });

    const results = {
      total: pendingOrders.length,
      updated: [],
      stillPending: [],
      errors: [],
    };

    for (const order of pendingOrders) {
      try {
        const payments = await razorpay.orders.fetchPayments(order.razorpayOrderId);
        const capturedPayment = payments.items.find((p) => p.status === "captured");

        if (!capturedPayment) {
          results.stillPending.push(order.orderNumber);
          continue;
        }

        // Payment mil gaya — order confirm karein
        await prisma.$transaction(async (tx) => {
          for (const item of order.items) {
            if (item.variantId) {
              await tx.productVariant.updateMany({
                where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
                data: { stockQuantity: { decrement: item.quantity } },
              });
            }
          }

          await tx.order.update({
            where: { id: order.id },
            data: {
              paymentStatus: "paid",
              status: "confirmed",
              razorpayPaymentId: capturedPayment.id,
            },
          });
        });

        results.updated.push(order.orderNumber);
      } catch (err) {
        console.error(`Sync error for order ${order.orderNumber}:`, err.message);
        results.errors.push({ orderNumber: order.orderNumber, error: err.message });
      }
    }

    res.json({ success: true, message: "Sync complete", results });
  } catch (error) {
    console.error("syncAllPendingOrders:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};