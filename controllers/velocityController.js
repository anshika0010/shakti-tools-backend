import prisma from "../prisma/client.js";
import { velocityRequest } from "../services/velocityAuth.js";

// ==================== 1. WAREHOUSE ====================

// Create Warehouse (Admin — ek baar setup ke liye)
export const createWarehouse = async (req, res) => {
  try {
    const {
      name,
      phone_number,
      gst_no,
      email,
      contact_person,
      street_address,
      zip,
      city,
      state,
      country,
    } = req.body;

    const result = await velocityRequest("POST", "/custom/api/v1/warehouse", {
      name,
      phone_number,
      gst_no,
      email,
      contact_person,
      address_attributes: {
        street_address,
        zip,
        city,
        state,
        country: country || "India",
      },
    });

    res.json({ success: true, warehouse: result.payload });
  } catch (error) {
    console.error("createWarehouse:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not create warehouse" });
  }
};

// ==================== 2. SERVICEABILITY ====================

// checkServiceability function ko thoda enhance karte hain
export const checkServiceability = async (req, res) => {
  try {
    const { from, to, payment_mode, shipment_type } = req.body;

    if (!from || !to || !payment_mode) {
      return res.status(400).json({ success: false, message: "from, to and payment_mode are required" });
    }

    const result = await velocityRequest("POST", "/custom/api/v1/serviceability", {
      from,
      to,
      payment_mode,
      shipment_type: shipment_type || "forward",
    });

    // NAYA — pehla wala courier "recommended" mark karo
    const couriers = result.result.serviceability_results.map((c, index) => ({
      ...c,
      recommended: index === 0,
    }));

    res.json({
      success: true,
      couriers,
      zone: result.result.zone,
      status: result.status,
    });
  } catch (error) {
    console.error("checkServiceability:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not check serviceability" });
  }
};
// ==================== 3. CREATE FORWARD SHIPMENT (Order + Courier Together) ====================

// Admin —order table se data lekar Velocity ko bhejta hai)
export const createShipment = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { carrier_id } = req.body || {};

    const order = await prisma.order.findUnique({
      where: { id: parseInt(orderId) },
      include: {
        items: {
          include: { product: true },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.velocityShipmentId) {
      return res.status(400).json({ success: false, message: "Shipment already created for this order" });
    }

    let totalWeight = 0;
    let maxLength = 10, maxBreadth = 10, totalHeight = 0;

    for (const item of order.items) {
      const w = Number(item.product?.weight ?? 0.5);
      const l = Number(item.product?.length ?? 15);
      const b = Number(item.product?.breadth ?? 10);
      const h = Number(item.product?.height ?? 10);

      totalWeight += w * item.quantity;
      maxLength = Math.max(maxLength, l);
      maxBreadth = Math.max(maxBreadth, b);
      totalHeight += h * item.quantity;
    }

    if (totalWeight <= 0) totalWeight = 0.1;

    const [firstName, ...rest] = (order.shippingFullName || "Customer").split(" ");
    const lastName = rest.join(" ") || "";

    const orderItems = order.items.map((item) => ({
      name: item.productName,
      sku: `${item.productId}-${item.variantId}`,
      units: item.quantity,
      selling_price: Number(item.priceAtPurchase),
      discount: 0,
      tax: Number(item.product?.taxRate ?? 0),
      hsn: item.product?.hsnCode || undefined,
    }));

    // NAYA — sirf remainingAmount, fallback totalAmount hataya
    const codCollectible = order.paymentMethod === "COD" ? Number(order.remainingAmount) : 0;

    const payload = {
      order_id: order.orderNumber,
      order_date: new Date(order.createdAt).toISOString().slice(0, 16).replace("T", " "),
      ...(carrier_id && { carrier_id }),
      billing_customer_name: firstName,
      billing_last_name: lastName,
      billing_address: order.shippingAddressLine1,
      billing_city: order.shippingCity,
      billing_pincode: order.shippingPincode,
      billing_state: order.shippingState,
      billing_country: order.shippingCountry || "India",
      billing_phone: order.shippingMobile,
      shipping_is_billing: true,
      print_label: true,
      order_items: orderItems,
      payment_method: order.paymentMethod === "COD" ? "COD" : "PREPAID",
      sub_total: Number(order.subtotal),
      cod_collectible: codCollectible,
      length: maxLength,
      breadth: maxBreadth,
      height: totalHeight,
      weight: totalWeight,
      pickup_location: "Default",
      warehouse_id: process.env.VELOCITY_WAREHOUSE_ID,
    };

    const result = await velocityRequest("POST", "/custom/api/v1/forward-order-orchestration", payload);

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: {
        velocityOrderId: result.payload.order_id,
        velocityShipmentId: result.payload.shipment_id,
        awbCode: result.payload.awb_code,
        courierName: result.payload.courier_name,
        labelUrl: result.payload.label_url,
        shipmentStatus: result.payload.awb_generated ? "awb_generated" : "order_created",
        status: "dispatched",
      },
    });

    res.json({ success: true, message: "Shipment created successfully", order: updatedOrder, velocityResponse: result.payload });
  } catch (error) {
    console.error("createShipment:", error?.response?.data || error.message);
    res.status(500).json({
      success: false,
      message: error?.response?.data?.message || "Could not create shipment",
    });
  }
};
// ==================== 4. CANCEL SHIPMENT ====================

export const cancelShipment = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await prisma.order.findUnique({ where: { id: parseInt(orderId) } });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!order.awbCode) {
      return res.status(400).json({ success: false, message: "No AWB found for this order" });
    }

    // NAYA — pehle hi check kar lein, Velocity ko call hi na karein
    if (order.shipmentStatus === "cancelled") {
      return res.status(400).json({
        success: false,
        message: "This shipment is already cancelled",
      });
    }

    const result = await velocityRequest("POST", "/custom/api/v1/cancel-order", {
      awbs: [order.awbCode],
    });

    await prisma.order.update({
      where: { id: order.id },
      data: {
        shipmentStatus: "cancelled",
        status: "confirmed",
      },
    });

    res.json({ success: true, message: result.message });
  } catch (error) {
    console.error("cancelShipment:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not cancel shipment" });
  }
};

// ==================== 5. ORDER TRACKING ====================

// User apna order track kar sake
export const trackOrder = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await prisma.order.findFirst({
      where: { id: parseInt(id), userId: req.user.id },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!order.awbCode) {
      return res.json({
        success: true,
        message: "Order not shipped yet",
        status: order.status,
      });
    }

    const result = await velocityRequest("POST", "/custom/api/v1/order-tracking", {
      awbs: [order.awbCode],
    });

    const trackingData = result.result[order.awbCode];

    res.json({ success: true, tracking: trackingData, orderStatus: order.status });
  } catch (error) {
    console.error("trackOrder:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not fetch tracking details" });
  }
};

// ==================== 6. SYNC TRACKING STATUS (Bulk, Admin/Cron Ke Liye) ====================

// Sab active shipments ka status Velocity se refresh karke DB update karta hai
export const syncShipmentStatuses = async (req, res) => {
  try {
    const activeOrders = await prisma.order.findMany({
      where: {
        awbCode: { not: null },
        shipmentStatus: { notIn: ["delivered", "cancelled", "rto"] },
      },
    });

    if (activeOrders.length === 0) {
      return res.json({ success: true, message: "No active shipments to sync", updated: [] });
    }

    const awbs = activeOrders.map((o) => o.awbCode);
    const result = await velocityRequest("POST", "/custom/api/v1/order-tracking", { awbs });

    const updated = [];

    for (const order of activeOrders) {
      const trackInfo = result.result[order.awbCode];
      if (!trackInfo) continue;

      const shipmentStatus = trackInfo.tracking_data.shipment_status;
      let orderStatus = order.status;

      if (shipmentStatus === "delivered") orderStatus = "delivered";
      else if (shipmentStatus?.includes("transit")) orderStatus = "shipped";
      else if (shipmentStatus === "out_for_delivery") orderStatus = "shipped";

      await prisma.order.update({
        where: { id: order.id },
        data: {
          shipmentStatus,
          status: orderStatus,
          // COD order delivered ho gaya to payment bhi collected maan lein
          ...(shipmentStatus === "delivered" &&
            order.paymentMethod === "COD" && { paymentStatus: "paid" }),
        },
      });

      updated.push({ orderNumber: order.orderNumber, shipmentStatus });
    }

    res.json({ success: true, message: "Sync complete", updated });
  } catch (error) {
    console.error("syncShipmentStatuses:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not sync shipment statuses" });
  }
};

// controllers/velocityController.js mein add karein
export const syncOrderByAwb = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { awbCode } = req.body;

    if (!awbCode) {
      return res.status(400).json({ success: false, message: "AWB code is required" });
    }

    const order = await prisma.order.findUnique({ where: { id: parseInt(orderId) } });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Velocity se tracking info fetch karein (isse courier name bhi milता hai)
    const result = await velocityRequest("POST", "/custom/api/v1/order-tracking", {
      awbs: [awbCode],
    });

    const trackInfo = result.result[awbCode];
    if (!trackInfo) {
      return res.status(404).json({ success: false, message: "AWB not found on Velocity" });
    }

    const shipmentTrack = trackInfo.tracking_data?.shipment_track?.[0];

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: {
        awbCode,
        velocityOrderId: shipmentTrack?.order_id || null,
        velocityShipmentId: shipmentTrack?.shipment_id || null,
        courierName: shipmentTrack?.courier_agent_details?.name || undefined,
        labelUrl: trackInfo.tracking_data?.label_url || null,
        shipmentStatus: trackInfo.tracking_data?.shipment_status || "awb_generated",
        status: "dispatched",
      },
    });

    res.json({ success: true, message: "Order synced from Velocity", order: updatedOrder });
  } catch (error) {
    console.error("syncOrderByAwb:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not sync order" });
  }
};

// ==================== 7. SUMMARY REPORT ====================

export const getVelocityReport = async (req, res) => {
  try {
    const { start_date_time, end_date_time, shipment_type } = req.query;

    if (!start_date_time || !end_date_time) {
      return res.status(400).json({ success: false, message: "start_date_time and end_date_time are required" });
    }

    const result = await velocityRequest("POST", "/custom/api/v1/reports", {
      start_date_time,
      end_date_time,
      shipment_type: shipment_type || "forward",
    });

    res.json({ success: true, report: result.payload });
  } catch (error) {
    console.error("getVelocityReport:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not fetch report" });
  }
};

// controllers/velocityController.js mein add karein

// Admin — kisi bhi order ko track kare
export const trackOrderAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await prisma.order.findUnique({
      where: { id: parseInt(id) },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!order.awbCode) {
      return res.json({
        success: true,
        message: "Order not shipped yet",
        status: order.status,
      });
    }

    const result = await velocityRequest("POST", "/custom/api/v1/order-tracking", {
      awbs: [order.awbCode],
    });

    const trackingData = result.result[order.awbCode];

    res.json({ success: true, tracking: trackingData, orderStatus: order.status });
  } catch (error) {
    console.error("trackOrderAdmin:", error?.response?.data || error.message);
    res.status(500).json({ success: false, message: "Could not fetch tracking details" });
  }
};