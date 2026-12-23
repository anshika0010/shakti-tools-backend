// controllers/paymentController.js — PayU
import prisma from "../prisma/client.js";
import * as payu from "../services/payu.js";
import { calculateOrderCharges } from "../utils/orderPricing.js";
import { recalculateAndFetchCart } from "../utils/cartHelpers.js";
import { validateCoupon } from "../utils/cartHelpers.js";

const generateOrderNumber = () => {
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.floor(1000 + Math.random() * 9000);
  return `ORD${timestamp}${random}`;
};

// Step A — Checkout click: DB order (pending) banta hai aur PayU payment page ke form fields milte hain.
// Browser ye form PayU ko POST karta hai; PayU payment ke baad /api/payu/success ya /failure par bhejta hai.
// Delivery charge / prepaid discount / COD ke rules: utils/orderPricing.js

// PayU form: txnid = order.payuTxnId (pehli baar orderNumber), amount = jo abhi online dena hai (COD par advance)
async function payuFormFor(order, user, address) {
  const productinfo = `Order ${order.orderNumber}`;
  return payu.buildPaymentForm({
    txnid: order.payuTxnId || order.orderNumber,
    amount: order.advanceAmount,
    productinfo,
    firstname: (address.fullName || user.name || "Customer").split(/\s+/)[0],
    // PayU email maangta hai; customer ka na ho to dukaan ka
    email: user.email || process.env.CONTACT_NOTIFY_EMAIL || process.env.EMAIL_FROM || "",
    phone: address.mobile || user.phone || "",
    udf1: String(order.id),
  });
}

export const createPaymentOrder = async (req, res) => {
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
    const { isCOD, deliveryCharge: shippingCost, prepaidDiscount, totalAmount, advanceAmount, remainingAmount } =
      calculateOrderCharges({ subtotal, couponDiscount: discountAmount, paymentMethod });

    if (totalAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid order amount" });
    }

    const orderNumber = generateOrderNumber();

    const dbOrder = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          orderNumber,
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
          prepaidDiscount,
          totalAmount,
          advanceAmount,
          remainingAmount,
          paymentMethod: isCOD ? "COD" : "PayU",
          paymentStatus: "pending",
          status: "pending",
          // Online kuch lena ho (prepaid poora, COD par advance) to PayU txn
          payuTxnId: advanceAmount > 0 ? orderNumber : null,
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

    // Online kuch nahi lena (COD bina advance) to order abhi confirm; warna PayU payment ke baad
    const payOnline = advanceAmount > 0;
    if (!payOnline) await confirmOrder(dbOrder.id);

    res.json({
      success: true,
      payu: payOnline ? await payuFormFor(dbOrder, req.user, address) : null,
      addressId,
      orderNumber: dbOrder.orderNumber,
      isCOD,
      subtotal,
      deliveryCharge: shippingCost,
      prepaidDiscount,
      totalAmount,
      advanceAmount,
      remainingAmount,
    });
  } catch (error) {
    console.error("createPaymentOrder:", error);
    res.status(500).json({ success: false, message: "Payment could not be started. Please try again." });
  }
};

// Step B — Order confirm: stock kam, coupon count, cart khaali.
// Prepaid: PayU payment ke baad (paymentStatus "paid").
// COD advance ke saath: advance PayU se aane ke baad ("partial_paid", baaki delivery par).
// COD bina advance: order banate hi (payment delivery par, "pending").
// Do baar call ho (PayU redirect + status check) to bhi sirf ek baar chalta hai.
async function confirmOrder(orderId, { mihpayid } = {}) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return false;
  const isCOD = order.paymentMethod === "COD";
  const paidOnline = Number(order.advanceAmount) > 0;

  return prisma.$transaction(async (tx) => {
    // Sirf abhi tak confirm na hua order — dusri request ko count 0 milega
    const claimed = await tx.order.updateMany({
      where: paidOnline
        ? { id: order.id, paymentStatus: { in: ["pending", "failed"] } }
        : { id: order.id, status: "pending" },
      data: paidOnline
        ? {
            paymentStatus: isCOD ? "partial_paid" : "paid",
            status: "confirmed",
            payuPaymentId: mihpayid || null,
            paymentUpdatedAt: new Date(),
          }
        : { status: "confirmed" },
    });
    if (claimed.count === 0) return false;

    for (const item of order.items) {
      if (!item.variantId) continue;
      const updated = await tx.productVariant.updateMany({
        where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
        data: { stockQuantity: { decrement: item.quantity } },
      });
      // Paisa aa chuka hai — order cancel nahi karte, admin ko pata chale
      if (updated.count === 0) {
        console.error("OVERSOLD after payment", { order: order.orderNumber, item: item.productName, qty: item.quantity });
      }
    }

    if (order.couponCode) {
      await tx.coupon.updateMany({
        where: { code: order.couponCode },
        data: { usedCount: { increment: 1 } },
      });
    }

    if (order.source === "cart") {
      const cart = await tx.cart.findUnique({ where: { userId: order.userId } });
      if (cart) {
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        await tx.cart.update({
          where: { id: cart.id },
          data: { totalAmount: 0, couponCode: null, discountAmount: 0, finalAmount: 0 },
        });
      }
    }
    return true;
  });
}

// PayU se status lekar order update (callback, status page aur sync — sab yahi use karte hain)
async function settleWithPayu(order) {
  if (["paid", "partial_paid"].includes(order.paymentStatus)) return { status: "success", already: true };

  const p = await payu.verifyPayment(order.payuTxnId || order.orderNumber);
  if (!p) return { status: "not_found" };

  if (p.status === "success") {
    // Amount check — jitna maanga tha utna hi aaya ho
    if (Math.abs(p.amount - Number(order.advanceAmount)) > 0.01) {
      console.error("PAYU AMOUNT MISMATCH", { order: order.orderNumber, paid: p.amount, expected: Number(order.advanceAmount) });
      return { status: "amount_mismatch" };
    }
    await confirmOrder(order.id, { mihpayid: p.mihpayid });
    return { status: "success", mihpayid: p.mihpayid };
  }

  if (p.status === "failure" && order.paymentStatus === "pending") {
    await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: "failed", paymentUpdatedAt: new Date() } });
  }
  return { status: p.status };
}

const ORDER_WITH_ITEMS = { items: true };

// Customer ke haal ke pending PayU orders PayU se check karo. PayU ka callback kabhi
// backend tak nahi pahunchta (customer ne app band kar diya, redirect mein POST kho gaya...),
// tab bhi "My Orders" kholte hi paid order confirm ho jaata hai. Fail ho to orders page na ruke.
const RECENT_PENDING_HOURS = 48;
export async function syncRecentPendingPayuOrders(userId) {
  try {
    const pending = await prisma.order.findMany({
      where: {
        userId,
        paymentStatus: "pending",
        payuTxnId: { not: null },
        status: { not: "cancelled" },
        createdAt: { gte: new Date(Date.now() - RECENT_PENDING_HOURS * 60 * 60 * 1000) },
      },
      include: ORDER_WITH_ITEMS,
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    if (!pending.length) return;

    // Ek hi API call mein sabka status; settle sirf unka jinka PayU par kuch hua
    const details = await payu.verifyPayments(pending.map((o) => o.payuTxnId));
    for (const order of pending) {
      const s = String(details[order.payuTxnId]?.status || "").toLowerCase();
      if (s === "success" || s === "failure") await settleWithPayu(order);
    }
  } catch (error) {
    console.error("syncRecentPendingPayuOrders:", error.message);
  }
}

// PayU yahan POST karta hai (surl / furl) — form-urlencoded body
// Hash check -> PayU verify API -> order confirm -> customer ko site ke result page par bhejo
const payuCallback = async (req, res) => {
  const body = req.body || {};
  const txnid = String(body.txnid || "");
  const front = payu.frontendUrl();
  // Retry wale txnid ("ORD123R45678") order number nahi hote: order mil jaaye to uska number bhejo
  let orderNumber = txnid;
  const goTo = (status) =>
    res.redirect(303, `${front}/payment/result?status=${status}&order=${encodeURIComponent(orderNumber)}`);

  try {
    if (!txnid || !payu.verifyResponseHash(body)) {
      console.error("PayU callback: invalid hash", { txnid, status: body.status });
      return goTo("failed");
    }

    const order = await prisma.order.findUnique({ where: { payuTxnId: txnid }, include: ORDER_WITH_ITEMS });
    if (!order) return goTo("failed");
    orderNumber = order.orderNumber;

    const result = await settleWithPayu(order);
    if (result.status === "success") return goTo("success");

    // Customer ne PayU page par khud cancel kiya: seedha shop page (wahan "Payment cancelled" dikhta hai)
    const cancelled =
      String(body.unmappedstatus || "").toLowerCase() === "usercancelled" ||
      /cancel/i.test(String(body.field9 || body.error_Message || ""));
    if (cancelled) return res.redirect(303, `${front}/shop?payment=cancelled`);

    if (result.status === "pending") return goTo("pending");
    return goTo("failed");
  } catch (error) {
    console.error("payuCallback:", error.message);
    // Status page khud PayU se dobara check kar lega
    return goTo("pending");
  }
};

export const payuSuccess = payuCallback;
export const payuFailure = payuCallback;

// Phone par UPI app se wapas aane par browser kabhi surl / furl ko GET se khol deta hai
// (POST body ke bina) — pehle yahan "Cannot GET /api/payu/success" aata tha.
// Body ka hash nahi hota, isliye yahan kuch confirm nahi karte: bas customer ko site par
// bhejo. Result page backend se status leta hai (wahi PayU verify API se check karta hai).
export const payuReturnGet = async (req, res) => {
  const front = payu.frontendUrl();
  const txnid = String(req.query?.txnid || "").trim();

  try {
    if (txnid) {
      const order = await prisma.order.findUnique({
        where: { payuTxnId: txnid },
        select: { orderNumber: true },
      });
      if (order) {
        return res.redirect(303, `${front}/payment/result?order=${encodeURIComponent(order.orderNumber)}`);
      }
    }
  } catch (error) {
    console.error("payuReturnGet:", error.message);
  }

  // Order pata nahi: result page browser mein save kiya hua aakhri order dekh lega
  return res.redirect(303, `${front}/payment/result`);
};

// Decimal / string / null -> number (null-safe)
const toMoney = (value) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

// GET /api/payment/status/:orderNumber — result page ke liye (customer ka apna order)
// Order abhi pending ho to PayU se dobara check karta hai
export const getPaymentStatus = async (req, res) => {
  try {
    let order = await prisma.order.findFirst({
      where: { orderNumber: String(req.params.orderNumber), userId: req.user.id },
      include: ORDER_WITH_ITEMS,
    });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    if (order.paymentStatus === "pending" && order.payuTxnId) {
      try {
        await settleWithPayu(order);
        order = await prisma.order.findUnique({ where: { id: order.id }, include: ORDER_WITH_ITEMS });
      } catch (error) {
        console.error("getPaymentStatus verify:", error.message);
      }
    }

    res.json({
      success: true,
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        source: order.source,
        totalAmount: order.totalAmount,
        advanceAmount: order.advanceAmount,
        remainingAmount: order.remainingAmount,
        payuPaymentId: order.payuPaymentId,
        itemCount: order.items.length,
        // Analytics (GA4 purchase) ke liye: sirf amounts aur products, koi personal data nahi.
        // Prisma Decimal JSON mein string ban jaata hai, isliye Number.
        subtotal: toMoney(order.subtotal),
        shippingCost: toMoney(order.shippingCost),
        discountAmount: toMoney(order.discountAmount),
        prepaidDiscount: toMoney(order.prepaidDiscount),
        couponCode: order.couponCode || null,
        items: (order.items || []).map((item) => ({
          productId: item.productId,
          productName: item.productName,
          variantId: item.variantId ?? null,
          size: item.size ?? null,
          quantity: Number(item.quantity) || 0,
          priceAtPurchase: toMoney(item.priceAtPurchase),
        })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/payment/retry/:orderNumber — failed/pending order ka payment dobara (naya PayU form)
export const retryPayment = async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { orderNumber: String(req.params.orderNumber), userId: req.user.id },
      include: { address: true, items: true },
    });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    // COD bina advance mein online kuch dena hi nahi
    const nothingOnline = order.paymentMethod === "COD" && !(Number(order.advanceAmount) > 0);
    if (nothingOnline || !["pending", "failed"].includes(order.paymentStatus) || order.status === "cancelled") {
      return res.status(400).json({ success: false, message: "This order cannot be paid again" });
    }

    // Pehle wala try kahin success to nahi ho gaya?
    const check = await settleWithPayu(order).catch(() => null);
    if (check?.status === "success") {
      return res.status(400).json({ success: false, message: "This order is already paid" });
    }

    // PayU ek txnid dobara nahi leta — naya txnid
    const txnid = `${order.orderNumber}R${Date.now().toString().slice(-5)}`.slice(0, 25);
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { payuTxnId: txnid, paymentStatus: "pending" },
    });

    const address = order.address || {
      fullName: order.shippingFullName,
      mobile: order.shippingMobile,
    };
    res.json({ success: true, payu: await payuFormFor(updated, req.user, address) });
  } catch (error) {
    console.error("retryPayment:", error.message);
    res.status(500).json({ success: false, message: "Payment could not be started. Please try again." });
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

    const { isCOD, deliveryCharge: shippingCost, prepaidDiscount, totalAmount, advanceAmount, remainingAmount } =
      calculateOrderCharges({ subtotal, couponDiscount: discountAmount, paymentMethod });

    if (totalAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid order amount" });
    }

    const orderNumber = generateOrderNumber();

    const dbOrder = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          orderNumber,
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
          prepaidDiscount,
          totalAmount,
          advanceAmount,
          remainingAmount,
          paymentMethod: isCOD ? "COD" : "PayU",
          paymentStatus: "pending",
          status: "pending",
          // Online kuch lena ho (prepaid poora, COD par advance) to PayU txn
          payuTxnId: advanceAmount > 0 ? orderNumber : null,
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

      // Coupon usage order confirm hone par badhta hai (confirmOrder)
      return newOrder;
    });

    const payOnline = advanceAmount > 0;
    if (!payOnline) await confirmOrder(dbOrder.id);

    res.json({
      success: true,
      payu: payOnline ? await payuFormFor(dbOrder, req.user, address) : null,
      orderNumber: dbOrder.orderNumber,
      addressId,
      isCOD,
      subtotal,
      deliveryCharge: shippingCost,
      prepaidDiscount,
      discountAmount, // NAYA
      couponCode: appliedCouponCode, // NAYA
      totalAmount,
      advanceAmount,
      remainingAmount,
    });
  } catch (error) {
    console.error("buyNow:", error);
    res.status(500).json({ success: false, message: "Payment could not be started. Please try again." });
  }
};

// POST /api/payment/sync/:orderId (admin) — ek order ka payment PayU se check
export const syncOrderStatus = async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: parseInt(req.params.orderId) },
      include: ORDER_WITH_ITEMS,
    });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (["paid", "partial_paid"].includes(order.paymentStatus)) {
      return res.json({ success: true, message: "Already paid", order });
    }
    if (!order.payuTxnId) {
      return res.status(400).json({ success: false, message: "No PayU transaction linked" });
    }

    const result = await settleWithPayu(order);
    const updated = await prisma.order.findUnique({ where: { id: order.id } });
    res.json({
      success: true,
      message: result.status === "success" ? "Order synced and confirmed" : `PayU status: ${result.status}`,
      payuStatus: result.status,
      order: updated,
    });
  } catch (error) {
    console.error("syncOrderStatus:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/payment/sync-all-pending (admin) — saare pending PayU orders ek saath check
export const syncAllPendingOrders = async (req, res) => {
  try {
    const pendingOrders = await prisma.order.findMany({
      where: { paymentStatus: "pending", payuTxnId: { not: null }, status: { not: "cancelled" } },
      include: ORDER_WITH_ITEMS,
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const results = { total: pendingOrders.length, updated: [], stillPending: [], failed: [], errors: [] };

    for (const order of pendingOrders) {
      try {
        const r = await settleWithPayu(order);
        if (r.status === "success") results.updated.push(order.orderNumber);
        else if (r.status === "failure") results.failed.push(order.orderNumber);
        else results.stillPending.push(order.orderNumber);
      } catch (err) {
        results.errors.push({ orderNumber: order.orderNumber, error: err.message });
      }
    }

    res.json({ success: true, message: "Sync complete", results });
  } catch (error) {
    console.error("syncAllPendingOrders:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/payment/admin/events?since=ISO (admin) — admin panel har ~10s poll karta hai.
// PayU se jo orders "since" ke baad paid / partial_paid / failed hue, wo laut te hain.
// Vercel serverless par SSE/WebSocket nahi chalta, isliye polling.
export const getPaymentEvents = async (req, res) => {
  try {
    const now = new Date();
    const sinceRaw = req.query.since ? new Date(String(req.query.since)) : null;
    // Pehli call (since nahi) — sirf "now" do, purane events toast na hon
    if (!sinceRaw || Number.isNaN(sinceRaw.getTime())) {
      return res.json({ success: true, now: now.toISOString(), events: [] });
    }
    // Zyada purana since na maane (tab band rehne ke baad flood na aaye)
    const floor = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    // 30s overlap: paymentUpdatedAt transaction commit se pehle set hota hai, beech ka event na chhoote.
    // Admin panel orderId + status se duplicate hata deta hai.
    const overlapped = new Date(sinceRaw.getTime() - 30 * 1000);
    const since = overlapped < floor ? floor : overlapped;

    const orders = await prisma.order.findMany({
      where: {
        paymentUpdatedAt: { gt: since, lte: now },
        paymentStatus: { in: ["paid", "partial_paid", "failed"] },
      },
      select: {
        id: true,
        orderNumber: true,
        paymentStatus: true,
        paymentMethod: true,
        advanceAmount: true,
        totalAmount: true,
        shippingFullName: true,
        payuPaymentId: true,
        paymentUpdatedAt: true,
      },
      orderBy: { paymentUpdatedAt: "asc" },
      take: 50,
    });

    res.json({
      success: true,
      now: now.toISOString(),
      events: orders.map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        status: o.paymentStatus === "failed" ? "failed" : "success",
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        amount: Number(o.advanceAmount),
        totalAmount: Number(o.totalAmount),
        customer: o.shippingFullName,
        payuPaymentId: o.payuPaymentId,
        at: o.paymentUpdatedAt,
      })),
    });
  } catch (error) {
    console.error("getPaymentEvents:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
};
