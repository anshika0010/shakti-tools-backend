import { prisma } from "../config/prisma.js";
import * as velocity from "./velocity/velocityApi.js";
import { isSuccess, VelocityError } from "./velocity/velocityClient.js";

/**
 * Business layer. This is where Prisma and Velocity meet.
 * Controllers should only ever call functions from this file.
 */

const STATUS_MAP = {
  "pickup scheduled": "PICKUP_SCHEDULED",
  "out for pickup": "PICKUP_SCHEDULED",
  "picked up": "IN_TRANSIT",
  "in transit": "IN_TRANSIT",
  "out for delivery": "OUT_FOR_DELIVERY",
  delivered: "DELIVERED",
  rto: "RTO",
  cancelled: "CANCELLED",
};

function mapStatus(raw) {
  if (!raw) return null;
  return STATUS_MAP[String(raw).toLowerCase().trim()] ?? null;
}

/** Velocity sends "2025-07-30 17:39:29" in IST with no offset. */
function parseIstDate(value) {
  if (!value) return null;
  const iso = value.includes("T") ? value : `${value.replace(" ", "T")}+05:30`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Warehouse
// ---------------------------------------------------------------------------
export async function registerWarehouse(input) {
  const response = await velocity.createWarehouse(input);

  if (!isSuccess(response) || !response?.payload?.warehouse_id) {
    throw new VelocityError("Warehouse creation failed", {
      status: 422,
      details: response,
    });
  }

  return prisma.warehouse.create({
    data: {
      velocityId: response.payload.warehouse_id,
      name: input.name,
      contactPerson: input.contactPerson,
      phoneNumber: input.phoneNumber,
      email: input.email,
      gstNo: input.gstNo ?? null,
      streetAddress: input.streetAddress,
      city: input.city,
      state: input.state,
      country: input.country ?? "India",
      zip: input.zip,
      isDefault: Boolean(input.isDefault),
    },
  });
}

// ---------------------------------------------------------------------------
// Serviceability
// ---------------------------------------------------------------------------
export async function getServiceableCarriers({ from, to, paymentMode, shipmentType }) {
  const response = await velocity.checkServiceability({ from, to, paymentMode, shipmentType });
  const carriers = response?.result?.serviceability_results ?? [];

  return {
    serviceable: carriers.length > 0,
    zone: response?.result?.zone ?? null,
    carriers: carriers.map((c) => ({ id: c.carrier_id, name: c.carrier_name })),
  };
}

// ---------------------------------------------------------------------------
// Forward shipment
// ---------------------------------------------------------------------------
function buildForwardPayload(order, warehouse) {
  const isCod = order.paymentMethod === "COD";

  return {
    order_id: order.orderId,
    order_date: order.orderDate, // "YYYY-MM-DD HH:mm"
    // Blank carrier_id => Velocity auto-assigns using your shipping rules
    ...(order.carrierId ? { carrier_id: order.carrierId } : {}),

    billing_customer_name: order.customer.firstName,
    billing_last_name: order.customer.lastName ?? "",
    billing_address: order.customer.address,
    billing_city: order.customer.city,
    billing_pincode: String(order.customer.pincode),
    billing_state: order.customer.state,
    billing_country: order.customer.country ?? "India",
    billing_email: order.customer.email ?? "",
    billing_phone: String(order.customer.phone),
    shipping_is_billing: true,
    print_label: true,

    order_items: order.items.map((item) => ({
      name: item.name,
      sku: item.sku,
      units: item.units,
      selling_price: item.sellingPrice,
      discount: item.discount ?? 0,
      tax: item.tax ?? 0,
    })),

    payment_method: order.paymentMethod,
    sub_total: order.subTotal,
    // Must be 0 for PREPAID - sending a non-zero value here is a common bug
    cod_collectible: isCod ? order.codCollectible ?? order.subTotal : 0,

    length: order.package.length,
    breadth: order.package.breadth,
    height: order.package.height,
    weight: order.package.weight, // kg

    pickup_location: warehouse.name,
    warehouse_id: warehouse.velocityId,
  };
}

/**
 * Creates + manifests a forward shipment in one call.
 * Writes a row first so a crash mid-flight never loses the order.
 */
export async function createForwardShipment(order) {
  const warehouse = order.warehouseId
    ? await prisma.warehouse.findUnique({ where: { id: order.warehouseId } })
    : await prisma.warehouse.findFirst({ where: { isDefault: true } });

  if (!warehouse) throw new VelocityError("No warehouse configured", { status: 400 });

  const payload = buildForwardPayload(order, warehouse);

  const shipment = await prisma.shipment.create({
    data: {
      orderId: order.orderId,
      type: "FORWARD",
      status: "ORDER_CREATED",
      paymentMethod: order.paymentMethod,
      subTotal: order.subTotal,
      codCollectible: payload.cod_collectible,
      warehouseId: warehouse.id,
      requestPayload: payload,
    },
  });

  try {
    const response = await velocity.createForwardOrderOrchestration(payload);
    const p = response?.payload ?? {};

    if (!isSuccess(response) || !p.awb_code) {
      throw new VelocityError("Shipment created but no AWB was generated", {
        status: 422,
        details: response,
      });
    }

    return await prisma.shipment.update({
      where: { id: shipment.id },
      data: {
        status: "MANIFESTED",
        velocityOrderId: p.order_id ?? null,
        velocityShipmentId: p.shipment_id ?? null,
        awbCode: p.awb_code,
        courierId: p.courier_company_id ?? null,
        courierName: p.courier_name ?? null,
        appliedWeight: p.applied_weight ?? null,
        labelUrl: p.label_url ?? null,
        manifestUrl: p.manifest_url ?? null,
        shippingCharges: p.charges?.frwd_charges?.shipping_charges ?? null,
        codCharges: p.charges?.frwd_charges?.cod_charges ?? null,
        rtoCharges: p.charges?.rto_charges?.rto_charges ?? null,
        rawResponse: response,
        lastError: null,
      },
    });
  } catch (error) {
    await prisma.shipment.update({
      where: { id: shipment.id },
      data: { status: "FAILED", lastError: error.message },
    });
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Reverse pickup
// ---------------------------------------------------------------------------
export async function createReversePickup(input) {
  const warehouse = await prisma.warehouse.findUnique({
    where: { id: input.warehouseId },
  });
  if (!warehouse) throw new VelocityError("Destination warehouse not found", { status: 400 });

  const payload = {
    order_id: input.orderId,
    order_date: input.orderDate,
    ...(input.carrierId ? { carrier_id: input.carrierId } : {}),

    pickup_customer_name: input.pickup.firstName,
    pickup_last_name: input.pickup.lastName ?? "",
    pickup_address: input.pickup.address,
    pickup_address_2: input.pickup.address2 ?? "",
    pickup_city: input.pickup.city,
    pickup_state: input.pickup.state,
    pickup_country: input.pickup.country ?? "India",
    pickup_pincode: String(input.pickup.pincode),
    pickup_email: input.pickup.email ?? "",
    pickup_phone: String(input.pickup.phone),
    pickup_isd_code: "91",

    shipping_customer_name: warehouse.contactPerson,
    shipping_address: warehouse.streetAddress,
    shipping_city: warehouse.city,
    shipping_state: warehouse.state,
    shipping_country: warehouse.country,
    shipping_pincode: String(warehouse.zip),
    shipping_email: warehouse.email,
    shipping_phone: String(warehouse.phoneNumber),
    shipping_isd_code: "91",

    warehouse_id: warehouse.velocityId,
    order_items: input.items.map((item) => ({
      name: item.name,
      sku: item.sku,
      units: item.units,
      selling_price: item.sellingPrice,
      discount: item.discount ?? 0,
      // QC only works if you've enabled it in Settings -> Return Quality Check
      // AND the SKU has the attributes filled in. Max 2 SKUs per QC return.
      ...(item.qcEnable
        ? {
            qc_enable: true,
            qc_product_name: item.qcProductName ?? item.name,
            qc_brand: item.qcBrand,
            qc_product_image: item.qcProductImage, // mandatory for QC
          }
        : {}),
    })),

    payment_method: "PREPAID",
    total_discount: String(input.totalDiscount ?? 0),
    sub_total: input.subTotal,
    length: input.package.length,
    breadth: input.package.breadth,
    height: input.package.height,
    weight: input.package.weight,
    request_pickup: true,
  };

  const response = await velocity.createReverseOrderOrchestration(payload);
  const p = response?.payload ?? {};

  return prisma.shipment.create({
    data: {
      orderId: input.orderId,
      type: "REVERSE",
      status: p.awb_generated ? "MANIFESTED" : "ORDER_CREATED",
      paymentMethod: "PREPAID",
      subTotal: input.subTotal,
      codCollectible: 0,
      velocityOrderId: p.order_id ?? null,
      velocityShipmentId: p.shipment_id ?? null,
      returnId: p.return_id ?? null,
      awbCode: p.awb_code ?? null,
      courierId: p.courier_company_id || null,
      courierName: p.courier_name ?? null,
      appliedWeight: p.applied_weight ?? null,
      reverseCharges: p.charges?.reverse_charges ?? null,
      warehouseId: warehouse.id,
      requestPayload: payload,
      rawResponse: response,
    },
  });
}

// ---------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------
export async function cancelShipments(awbs) {
  const response = await velocity.cancelOrders(awbs);

  // Cancellation is async on Velocity's side - mark as pending, confirm via tracking
  await prisma.shipment.updateMany({
    where: { awbCode: { in: Array.isArray(awbs) ? awbs : [awbs] } },
    data: { status: "CANCELLED" },
  });

  return response;
}

// ---------------------------------------------------------------------------
// Tracking (poll this on a cron - the docs list no webhook)
// ---------------------------------------------------------------------------
export async function syncTracking(awbs) {
  const list = Array.isArray(awbs) ? awbs : [awbs];
  const response = await velocity.trackOrders(list);
  const results = response?.result ?? {};
  const updated = [];

  for (const [awb, entry] of Object.entries(results)) {
    const data = entry?.tracking_data;
    if (!data) continue;

    const shipment = await prisma.shipment.findUnique({ where: { awbCode: awb } });
    if (!shipment) continue;

    const nextStatus = mapStatus(data.shipment_status);

    const events = (data.shipment_track_activities ?? [])
      .map((a) => ({
        shipmentId: shipment.id,
        activity: a.activity,
        location: a.location ?? null,
        occurredAt: parseIstDate(a.date),
      }))
      .filter((e) => e.occurredAt);

    await prisma.$transaction([
      prisma.trackingEvent.createMany({ data: events, skipDuplicates: true }),
      prisma.shipment.update({
        where: { id: shipment.id },
        data: nextStatus ? { status: nextStatus } : {},
      }),
    ]);

    updated.push({ awb, status: nextStatus ?? shipment.status, trackUrl: data.track_url });
  }

  return updated;
}

/** Convenience: everything still moving, for your cron job. */
export function findActiveAwbs(limit = 50) {
  return prisma.shipment
    .findMany({
      where: {
        awbCode: { not: null },
        status: { in: ["MANIFESTED", "PICKUP_SCHEDULED", "IN_TRANSIT", "OUT_FOR_DELIVERY"] },
      },
      select: { awbCode: true },
      take: limit,
      orderBy: { updatedAt: "asc" },
    })
    .then((rows) => rows.map((r) => r.awbCode));
}

export function getSummaryReport(params) {
  return velocity.getSummaryReport(params);
}