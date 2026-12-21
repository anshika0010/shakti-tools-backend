import crypto from "node:crypto";
import prisma from "../prisma/client.js";
import * as sr from "../services/shiprocket.js";

const PICKUP_LOCATION = () => process.env.SHIPROCKET_PICKUP_LOCATION || "Primary";
const PICKUP_PINCODE = () => process.env.SHIPROCKET_PICKUP_PINCODE;

/* ================================================================== */
/* Helpers                                                             */
/* ================================================================== */

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// Shiprocket ke status ("IN TRANSIT", "Canceled", "PICKUP SCHEDULED") -> hamara snake_case
export function normalizeShipmentStatus(raw) {
  if (!raw) return null;
  const s = String(raw).toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (s === "canceled" || s === "cancellation_requested") return "cancelled";
  if (["pickup_generated", "pickup_queued", "out_for_pickup", "pickup_rescheduled"].includes(s)) return "pickup_scheduled";
  if (s === "shipped") return "in_transit";
  return s;
}

const SHIPPED_STATUSES = new Set([
  "picked_up", "in_transit", "reached_at_destination_hub", "out_for_delivery",
  "undelivered", "delayed", "misrouted", "in_flight", "reached_destination_hub",
]);

// Shipment status ke hisaab se Order.status / paymentStatus kya ho
function orderUpdateForStatus(order, shipmentStatus) {
  if (!shipmentStatus) return {};
  if (shipmentStatus === "delivered") {
    return {
      status: "delivered",
      // COD delivered = courier ne paisa le liya
      ...(order.paymentMethod === "COD" && order.paymentStatus !== "paid" && { paymentStatus: "paid" }),
    };
  }
  if (SHIPPED_STATUSES.has(shipmentStatus)) return { status: "shipped" };
  return {};
}

// "2026-12-21 14:05" IST mein — Shiprocket yahi format maangta hai
const istDateTime = (date) => {
  const ist = new Date(new Date(date).getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 16).replace("T", " ");
};

// Shiprocket bina offset ke IST time bhejta hai: "2026-12-21 14:05:00"
const parseIst = (v) => {
  if (!v) return null;
  const str = String(v).trim();
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(str) ? str : `${str.replace(" ", "T")}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
};

// Order items se package ka weight (kg) aur size (cm)
function packageFor(order) {
  let weight = 0;
  let length = 10;
  let breadth = 10;
  let height = 0;

  for (const item of order.items) {
    const p = item.product || {};
    const qty = item.quantity || 1;
    weight += Number(p.weight ?? 0.5) * qty;
    length = Math.max(length, Number(p.length ?? 15));
    breadth = Math.max(breadth, Number(p.breadth ?? 10));
    height += Number(p.height ?? 10) * qty;
  }

  return {
    weight: Math.max(0.1, round2(weight)),
    length: round2(length),
    breadth: round2(breadth),
    height: Math.max(1, round2(height)),
  };
}

// COD par courier ko kitna lena hai: total - jo advance online aa chuka
function codCollectable(order) {
  const advancePaid = ["paid", "partial_paid"].includes(order.paymentStatus) ? Number(order.advanceAmount || 0) : 0;
  return round2(Number(order.totalAmount) - advancePaid);
}

function buildAdhocPayload(order) {
  const isCod = order.paymentMethod === "COD";
  const pkg = packageFor(order);
  const [firstName, ...rest] = (order.shippingFullName || order.user?.name || "Customer").trim().split(/\s+/);

  const items = order.items.map((item) => ({
    name: [item.productName, item.size, item.flavour].filter(Boolean).join(" - ").slice(0, 190),
    sku: item.variant?.sku || item.product?.sku || `${item.productId}-${item.variantId ?? 0}`,
    units: item.quantity,
    selling_price: round2(item.priceAtPurchase),
    discount: 0,
    tax: Number(item.product?.taxRate ?? 0) || "",
    hsn: item.product?.hsnCode || "",
  }));

  const itemsTotal = round2(items.reduce((sum, i) => sum + i.selling_price * i.units, 0));
  const advance = isCod ? round2(Number(order.totalAmount) - codCollectable(order)) : 0;

  // Shiprocket total = sub_total + shipping_charges - total_discount
  // COD par ye total = courier ko collect karna hai (advance minus karke)
  return {
    order_id: order.orderNumber,
    order_date: istDateTime(order.createdAt),
    pickup_location: PICKUP_LOCATION(),

    billing_customer_name: firstName,
    billing_last_name: rest.join(" "),
    billing_address: order.shippingAddressLine1 || "",
    billing_address_2: [order.shippingAddressLine2, order.shippingLandmark].filter(Boolean).join(", "),
    billing_city: order.shippingCity || "",
    billing_pincode: String(order.shippingPincode || ""),
    billing_state: order.shippingState || "",
    billing_country: order.shippingCountry || "India",
    billing_email: order.user?.email || "",
    billing_phone: String(order.shippingMobile || order.user?.phone || "").replace(/\D/g, "").slice(-10),
    shipping_is_billing: true,

    order_items: items,
    payment_method: isCod ? "COD" : "Prepaid",
    shipping_charges: round2(order.shippingCost),
    total_discount: round2(Number(order.discountAmount || 0) + Number(order.prepaidDiscount || 0) + advance),
    sub_total: itemsTotal,

    ...pkg,
  };
}

const ORDER_INCLUDE = {
  items: { include: { product: true, variant: true } },
  user: { select: { name: true, email: true, phone: true } },
};

async function loadOrder(id) {
  const orderId = parseInt(id);
  if (!Number.isInteger(orderId)) return null;
  return prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
}

const sendError = (res, error, fallback) => {
  console.error(`${fallback}:`, error.details || error.message);
  const status = error instanceof sr.ShiprocketError ? error.status : 500;
  res.status(status).json({ success: false, message: error.message || fallback });
};

/* ================================================================== */
/* Shipment steps (har step DB mein save hota hai — fail ho to wahin se dobara)
/* ================================================================== */

async function stepCreateOrder(order) {
  if (order.shiprocketOrderId && order.shiprocketShipmentId) return order;

  const res = await sr.createAdhocOrder(buildAdhocPayload(order));
  if (!res?.order_id || !res?.shipment_id) {
    throw new sr.ShiprocketError(res?.message || "Shiprocket order was not created", { status: 422, details: res });
  }

  return prisma.order.update({
    where: { id: order.id },
    data: {
      shiprocketOrderId: String(res.order_id),
      shiprocketShipmentId: String(res.shipment_id),
      shipmentStatus: "order_created",
      shipmentError: null,
    },
    include: ORDER_INCLUDE,
  });
}

async function stepAssignAwb(order, courierId) {
  if (order.awbCode) return order;

  const d = await sr.assignAwb(Number(order.shiprocketShipmentId), courierId);
  return prisma.order.update({
    where: { id: order.id },
    data: {
      awbCode: String(d.awb_code),
      courierId: d.courier_company_id ? Number(d.courier_company_id) : courierId || null,
      courierName: d.courier_name || null,
      ...(d.freight_charges != null && { shippingCharge: round2(d.freight_charges) }),
      shipmentStatus: "awb_generated",
      status: "dispatched",
      shipmentError: null,
    },
    include: ORDER_INCLUDE,
  });
}

async function stepPickup(order) {
  if (order.pickupScheduledAt) return order;

  const r = await sr.generatePickup(Number(order.shiprocketShipmentId));
  return prisma.order.update({
    where: { id: order.id },
    data: {
      pickupScheduledAt: parseIst(r.pickup_scheduled_date) || new Date(),
      pickupTokenNumber: r.pickup_token_number ? String(r.pickup_token_number) : null,
      shipmentStatus: "pickup_scheduled",
      shipmentError: null,
    },
    include: ORDER_INCLUDE,
  });
}

async function stepLabel(order, { force = false } = {}) {
  if (order.labelUrl && !force) return order;
  const labelUrl = await sr.generateLabel(Number(order.shiprocketShipmentId));
  return prisma.order.update({ where: { id: order.id }, data: { labelUrl }, include: ORDER_INCLUDE });
}

async function stepManifest(order, { force = false } = {}) {
  if (order.manifestUrl && !force) return order;

  try {
    await sr.generateManifest(Number(order.shiprocketShipmentId));
  } catch (error) {
    // Manifest pehle ban chuka ho to generate error deta hai — tab sirf print karo
    if (!/already/i.test(error.message)) throw error;
  }
  const manifestUrl = await sr.printManifest(Number(order.shiprocketOrderId));
  return prisma.order.update({ where: { id: order.id }, data: { manifestUrl }, include: ORDER_INCLUDE });
}

async function stepInvoice(order, { force = false } = {}) {
  if (order.invoiceUrl && !force) return order;
  const invoiceUrl = await sr.printInvoice(order.shiprocketOrderId);
  return prisma.order.update({ where: { id: order.id }, data: { invoiceUrl }, include: ORDER_INCLUDE });
}

const strip = (order) => {
  const { items, user, ...rest } = order;
  return rest;
};

/* ================================================================== */
/* Admin APIs                                                          */
/* ================================================================== */

// POST /api/shipping/serviceability/:orderId — order ke pincode/weight/COD ke liye couriers + rate
export const getCouriersForOrder = async (req, res) => {
  try {
    const order = await loadOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (!order.shippingPincode) return res.status(400).json({ success: false, message: "Order has no delivery pincode" });
    if (!PICKUP_PINCODE()) return res.status(500).json({ success: false, message: "SHIPROCKET_PICKUP_PINCODE is not set" });

    const pkg = packageFor(order);
    const isCod = order.paymentMethod === "COD";
    const result = await sr.checkServiceability({
      pickupPincode: PICKUP_PINCODE(),
      deliveryPincode: order.shippingPincode,
      weight: pkg.weight,
      cod: isCod,
      declaredValue: Number(order.totalAmount),
    });

    res.json({
      success: true,
      ...result,
      pickupPincode: PICKUP_PINCODE(),
      deliveryPincode: order.shippingPincode,
      paymentMode: isCod ? "COD" : "Prepaid",
      codAmount: isCod ? codCollectable(order) : 0,
      package: pkg,
    });
  } catch (error) {
    sendError(res, error, "Could not check serviceability");
  }
};

// POST /api/shipping/ship/:orderId  { courierId? }
// Poora flow: order create -> AWB -> pickup -> label -> manifest -> invoice.
// Beech mein fail ho to jo ho gaya wo save rehta hai; dobara call wahin se aage badhta hai.
export const shipOrder = async (req, res) => {
  let order;
  try {
    order = await loadOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (order.status === "cancelled") return res.status(400).json({ success: false, message: "Order is cancelled" });
    if (order.shipmentStatus === "cancelled" && order.shiprocketOrderId) {
      return res.status(400).json({ success: false, message: "Shipment was cancelled. Reset it before shipping again." });
    }

    const courierId = req.body?.courierId ? Number(req.body.courierId) : undefined;
    const steps = [];
    const warnings = [];

    // Zaroori steps — inke bina shipment nahi banta
    order = await stepCreateOrder(order);
    steps.push("order_created");
    order = await stepAssignAwb(order, courierId);
    steps.push("awb_assigned");

    // Documents/pickup — fail ho to bhi shipment ban chuka hai, admin baad mein retry kar sakta hai
    for (const [name, fn] of [
      ["pickup", stepPickup],
      ["label", stepLabel],
      ["manifest", stepManifest],
      ["invoice", stepInvoice],
    ]) {
      try {
        order = await fn(order);
        steps.push(name);
      } catch (error) {
        console.error(`ship ${name}:`, error.details || error.message);
        warnings.push(`${name}: ${error.message}`);
      }
    }

    if (warnings.length) {
      order = await prisma.order.update({
        where: { id: order.id },
        data: { shipmentError: warnings.join(" | ").slice(0, 1000) },
        include: ORDER_INCLUDE,
      });
    }

    res.json({
      success: true,
      message: warnings.length ? "Shipment created, some steps need a retry" : "Shipment created",
      steps,
      warnings,
      order: strip(order),
    });
  } catch (error) {
    if (order?.id) {
      await prisma.order
        .update({ where: { id: order.id }, data: { shipmentError: String(error.message).slice(0, 1000) } })
        .catch(() => {});
    }
    sendError(res, error, "Could not create shipment");
  }
};

// POST /api/shipping/:step/:orderId — ek step dobara (pickup | label | manifest | invoice)
const STEP_FNS = { pickup: stepPickup, label: stepLabel, manifest: stepManifest, invoice: stepInvoice };

export const retryStep = async (req, res) => {
  try {
    const fn = STEP_FNS[req.params.step];
    if (!fn) return res.status(400).json({ success: false, message: "Unknown step" });

    let order = await loadOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (!order.awbCode) return res.status(400).json({ success: false, message: "Create the shipment first" });
    if (order.shipmentStatus === "cancelled") return res.status(400).json({ success: false, message: "Shipment is cancelled" });

    order = await fn(order, { force: req.params.step !== "pickup" });
    order = await prisma.order.update({ where: { id: order.id }, data: { shipmentError: null }, include: ORDER_INCLUDE });
    res.json({ success: true, order: strip(order) });
  } catch (error) {
    sendError(res, error, `Could not complete ${req.params.step}`);
  }
};

// POST /api/shipping/cancel/:orderId
export const cancelShipment = async (req, res) => {
  try {
    const order = await loadOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (!order.shiprocketOrderId) return res.status(400).json({ success: false, message: "No shipment for this order" });
    if (order.shipmentStatus === "cancelled") {
      return res.status(400).json({ success: false, message: "This shipment is already cancelled" });
    }
    if (SHIPPED_STATUSES.has(order.shipmentStatus) || order.shipmentStatus === "delivered") {
      return res.status(400).json({ success: false, message: "Shipment is already picked up and cannot be cancelled" });
    }

    await sr.cancelOrder(order.shiprocketOrderId);

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { shipmentStatus: "cancelled", status: "confirmed", shipmentError: null },
    });
    res.json({ success: true, message: "Shipment cancelled", order: updated });
  } catch (error) {
    sendError(res, error, "Could not cancel shipment");
  }
};

// POST /api/shipping/reset/:orderId — cancelled shipment ka data saaf, taaki dobara "Ship Now" ho sake
export const resetShipment = async (req, res) => {
  try {
    const order = await loadOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (order.shipmentStatus !== "cancelled") {
      return res.status(400).json({ success: false, message: "Only a cancelled shipment can be reset" });
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        shiprocketOrderId: null, shiprocketShipmentId: null, awbCode: null, courierId: null,
        courierName: null, shippingCharge: null, labelUrl: null, manifestUrl: null, invoiceUrl: null,
        pickupScheduledAt: null, pickupTokenNumber: null, trackingUrl: null, expectedDeliveryAt: null,
        shipmentStatus: "not_shipped", shipmentError: null,
      },
    });
    res.json({ success: true, order: updated });
  } catch (error) {
    sendError(res, error, "Could not reset shipment");
  }
};

/* ================================================================== */
/* Tracking                                                            */
/* ================================================================== */

// Tracking response se order update + saaf data (frontend ke liye)
async function applyTracking(order, data) {
  if (!data) return null;
  const track = data.shipment_track?.[0] || {};
  const status = normalizeShipmentStatus(track.current_status);

  const update = {
    ...(status && status !== order.shipmentStatus && { shipmentStatus: status }),
    ...(data.track_url && data.track_url !== order.trackingUrl && { trackingUrl: data.track_url }),
    ...(parseIst(track.edd || data.etd) && { expectedDeliveryAt: parseIst(track.edd || data.etd) }),
    ...orderUpdateForStatus(order, status),
  };
  if (Object.keys(update).length) {
    await prisma.order.update({ where: { id: order.id }, data: update });
  }

  return {
    awb: order.awbCode,
    courierName: track.courier_name || order.courierName,
    status: status || order.shipmentStatus,
    statusLabel: track.current_status || null,
    trackUrl: data.track_url || order.trackingUrl,
    expectedDelivery: track.edd || data.etd || null,
    deliveredAt: track.delivered_date || null,
    activities: (data.shipment_track_activities || []).map((a) => ({
      date: a.date,
      status: a["sr-status-label"] || a.status,
      activity: a.activity,
      location: a.location,
    })),
  };
}

async function trackingResponse(res, order) {
  if (!order.awbCode || order.shipmentStatus === "cancelled") {
    return res.json({ success: true, message: "Order not shipped yet", status: order.status, tracking: null });
  }
  const data = await sr.trackAwb(order.awbCode);
  const tracking = await applyTracking(order, data);
  res.json({ success: true, tracking, orderStatus: tracking ? orderUpdateForStatus(order, tracking.status).status || order.status : order.status });
}

// GET /api/shipping/track/:id — customer apna order
export const trackMyOrder = async (req, res) => {
  try {
    const order = await prisma.order.findFirst({ where: { id: parseInt(req.params.id), userId: req.user.id } });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    await trackingResponse(res, order);
  } catch (error) {
    sendError(res, error, "Could not fetch tracking details");
  }
};

// GET /api/shipping/track-admin/:id
export const trackOrderAdmin = async (req, res) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    await trackingResponse(res, order);
  } catch (error) {
    sendError(res, error, "Could not fetch tracking details");
  }
};

// POST /api/shipping/track-public { orderNumber, contact }
// Bina login ke tracking (Order Tracking page): order number + us order ka email ya mobile
const normPhone = (v) => String(v || "").replace(/\D/g, "").slice(-10);

export const trackOrderPublic = async (req, res) => {
  try {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const contact = String(req.body?.contact || "").trim().toLowerCase();
    if (!orderNumber || !contact) {
      return res.status(400).json({ success: false, message: "Order number and email or mobile are required" });
    }

    const order = await prisma.order.findUnique({
      where: { orderNumber },
      include: { user: { select: { email: true, phone: true } } },
    });

    const matches =
      order &&
      ((contact.includes("@") && order.user?.email && order.user.email.toLowerCase() === contact) ||
        (normPhone(contact).length === 10 &&
          [order.shippingMobile, order.user?.phone].some((p) => normPhone(p) === normPhone(contact))));

    // Order na mile ya contact match na ho — ek hi message (kisi aur ka order guess na ho sake)
    if (!matches) {
      return res.status(404).json({ success: false, message: "No order found with these details" });
    }

    let tracking = null;
    if (order.awbCode && order.shipmentStatus !== "cancelled") {
      try {
        tracking = await applyTracking(order, await sr.trackAwb(order.awbCode));
      } catch (error) {
        console.error("trackOrderPublic:", error.message);
      }
    }

    res.json({
      success: true,
      order: {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentMethod: order.paymentMethod,
        shipmentStatus: tracking?.status || order.shipmentStatus,
        courierName: tracking?.courierName || order.courierName,
        awbCode: order.awbCode,
        trackingUrl: tracking?.trackUrl || order.trackingUrl,
        expectedDeliveryAt: order.expectedDeliveryAt,
        createdAt: order.createdAt,
      },
      tracking,
    });
  } catch (error) {
    sendError(res, error, "Could not fetch tracking details");
  }
};

// Order controller bhi yahi use karta hai (admin order detail)
export async function getTrackingForOrder(order) {
  if (!order?.awbCode || order.shipmentStatus === "cancelled") return null;
  return applyTracking(order, await sr.trackAwb(order.awbCode));
}

// POST /api/shipping/sync-all — saare chalte shipments ka status (cron / admin button)
export const syncShipmentStatuses = async (req, res) => {
  try {
    const active = await prisma.order.findMany({
      where: {
        awbCode: { not: null },
        shipmentStatus: { notIn: ["delivered", "cancelled", "rto_delivered", "lost"] },
      },
      orderBy: { updatedAt: "asc" },
      take: 50,
    });

    const updated = [];
    const failed = [];
    for (const order of active) {
      try {
        const t = await applyTracking(order, await sr.trackAwb(order.awbCode));
        if (t) updated.push({ orderNumber: order.orderNumber, shipmentStatus: t.status });
      } catch (error) {
        failed.push({ orderNumber: order.orderNumber, error: error.message });
      }
    }

    res.json({ success: true, message: "Sync complete", updated, failed });
  } catch (error) {
    sendError(res, error, "Could not sync shipment statuses");
  }
};

// POST /api/shipping/sync-awb/:orderId { awbCode }
// Shiprocket panel mein haath se bana shipment is order se jodna
export const syncOrderByAwb = async (req, res) => {
  try {
    const awbCode = String(req.body?.awbCode || "").trim();
    if (!awbCode) return res.status(400).json({ success: false, message: "AWB code is required" });

    const order = await prisma.order.findUnique({ where: { id: parseInt(req.params.orderId) } });
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    const data = await sr.trackAwb(awbCode);
    const track = data?.shipment_track?.[0];
    if (!track) return res.status(404).json({ success: false, message: "AWB not found on Shiprocket" });

    const status = normalizeShipmentStatus(track.current_status) || "awb_generated";
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        awbCode,
        shiprocketOrderId: track.order_id ? String(track.order_id) : order.shiprocketOrderId,
        shiprocketShipmentId: track.shipment_id ? String(track.shipment_id) : order.shiprocketShipmentId,
        courierId: track.courier_company_id ? Number(track.courier_company_id) : order.courierId,
        courierName: track.courier_name || order.courierName,
        trackingUrl: data.track_url || order.trackingUrl,
        shipmentStatus: status,
        shipmentError: null,
        status: "dispatched",
        ...orderUpdateForStatus(order, status),
      },
    });

    res.json({ success: true, message: "Order synced from Shiprocket", order: updated });
  } catch (error) {
    sendError(res, error, "Could not sync order");
  }
};

/* ================================================================== */
/* Webhook — Shiprocket khud status bhejta hai                         */
/* Panel: Settings -> API -> Webhooks. URL: https://<backend>/api/shipping/webhook
/* Token: SHIPROCKET_WEBHOOK_TOKEN (header "x-api-key" mein aata hai)  */
/* Note: Shiprocket URL mein "shiprocket"/"kartrocket"/"sr"/"kr" shabd allow nahi karta.
/* ================================================================== */
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const shiprocketWebhook = async (req, res) => {
  const expected = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!expected || !safeEqual(req.get("x-api-key"), expected)) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  // Shiprocket ko hamesha jaldi 200 chahiye, warna wo retry karta rehta hai
  try {
    const body = req.body || {};
    const awb = body.awb ? String(body.awb) : null;
    const status = normalizeShipmentStatus(body.current_status || body.shipment_status);

    const order = awb
      ? await prisma.order.findFirst({ where: { awbCode: awb } })
      : body.order_id
        ? await prisma.order.findUnique({ where: { orderNumber: String(body.order_id) } })
        : null;

    if (order && status && order.shipmentStatus !== "cancelled") {
      await prisma.order.update({
        where: { id: order.id },
        data: {
          shipmentStatus: status,
          ...(parseIst(body.etd) && { expectedDeliveryAt: parseIst(body.etd) }),
          ...(body.courier_name && !order.courierName && { courierName: body.courier_name }),
          ...orderUpdateForStatus(order, status),
        },
      });
    }
  } catch (error) {
    console.error("shiprocketWebhook:", error.message);
  }

  res.json({ success: true });
};
