// services/shiprocket.js — Shiprocket external API ka chhota client
// Docs: https://apidocs.shiprocket.in
//
// Login API User (Shiprocket panel -> Settings -> API -> Configure -> Create API User)
// ke email/password se hota hai, apne normal Shiprocket login se nahi.
import axios from "axios";
import redis from "../config/redis.js";

const BASE_URL = "https://apiv2.shiprocket.in/v1/external";
const TOKEN_KEY = `shaktitools:${process.env.NODE_ENV || "dev"}:shiprocket:token`;
// Token 240 ghante (10 din) chalta hai — 9 din baad naya le lo
const TOKEN_TTL_SECONDS = 9 * 24 * 60 * 60;

let memoryToken = null;
let memoryTokenExpiresAt = 0;
let loginPromise = null;

export class ShiprocketError extends Error {
  constructor(message, { status = 502, details = null } = {}) {
    super(message);
    this.name = "ShiprocketError";
    this.status = status;
    this.details = details;
  }
}

// Shiprocket ke error response se padhne laayak message nikalo
const errorMessage = (data, fallback) => {
  if (!data) return fallback;
  if (typeof data === "string") return data.slice(0, 300);
  const fieldErrors = data.errors && typeof data.errors === "object"
    ? Object.values(data.errors).flat().filter(Boolean).join(", ")
    : "";
  return fieldErrors || data.message || fallback;
};

async function login() {
  const { SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD } = process.env;
  if (!SHIPROCKET_EMAIL || !SHIPROCKET_PASSWORD) {
    throw new ShiprocketError("SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD are not set", { status: 500 });
  }

  try {
    const { data } = await axios.post(
      `${BASE_URL}/auth/login`,
      { email: SHIPROCKET_EMAIL, password: SHIPROCKET_PASSWORD },
      { timeout: 15000 }
    );
    if (!data?.token) throw new ShiprocketError("Shiprocket login returned no token", { details: data });
    return data.token;
  } catch (error) {
    if (error instanceof ShiprocketError) throw error;
    throw new ShiprocketError(
      `Shiprocket login failed: ${errorMessage(error.response?.data, error.message)}`,
      { status: 502, details: error.response?.data }
    );
  }
}

// Token: pehle memory, phir Redis (server restart / kai instances), warna naya login
export async function getToken({ force = false } = {}) {
  if (!force && memoryToken && Date.now() < memoryTokenExpiresAt) return memoryToken;

  if (!force) {
    try {
      const cached = await redis.get(TOKEN_KEY);
      if (cached) {
        const ttl = await redis.ttl(TOKEN_KEY);
        memoryToken = cached;
        memoryTokenExpiresAt = Date.now() + Math.max(ttl, 60) * 1000;
        return cached;
      }
    } catch (e) {
      console.error("[shiprocket token read]", e.message);
    }
  }

  // Ek saath kai requests aayein to login sirf ek baar ho
  if (!loginPromise) {
    loginPromise = login()
      .then(async (token) => {
        memoryToken = token;
        memoryTokenExpiresAt = Date.now() + TOKEN_TTL_SECONDS * 1000;
        try {
          await redis.set(TOKEN_KEY, token, "EX", TOKEN_TTL_SECONDS);
        } catch (e) {
          console.error("[shiprocket token write]", e.message);
        }
        return token;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

async function clearToken() {
  memoryToken = null;
  memoryTokenExpiresAt = 0;
  try {
    await redis.del(TOKEN_KEY);
  } catch {
    /* koi baat nahi */
  }
}

// Har API call: "Authorization: Bearer <token>". 401 aaye to ek baar naya token lekar dobara.
export async function shiprocketRequest(method, path, { data, params } = {}, retried = false) {
  const token = await getToken();

  try {
    const res = await axios({
      method,
      url: `${BASE_URL}${path}`,
      data,
      params,
      timeout: 30000,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    return res.data;
  } catch (error) {
    const status = error.response?.status;
    if (status === 401 && !retried) {
      await clearToken();
      return shiprocketRequest(method, path, { data, params }, true);
    }
    throw new ShiprocketError(errorMessage(error.response?.data, error.message), {
      status: status && status < 500 ? 422 : 502,
      details: error.response?.data,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Step 3 — Serviceability (courier list + shipping charge)            */
/* ------------------------------------------------------------------ */
export async function checkServiceability({ pickupPincode, deliveryPincode, weight, cod, declaredValue }) {
  const res = await shiprocketRequest("GET", "/courier/serviceability/", {
    params: {
      pickup_postcode: pickupPincode,
      delivery_postcode: deliveryPincode,
      weight,
      cod: cod ? 1 : 0,
      ...(declaredValue ? { declared_value: declaredValue } : {}),
    },
  });

  const companies = res?.data?.available_courier_companies || [];
  const recommendedId =
    res?.data?.recommended_courier_company_id ?? res?.data?.shiprocket_recommended_courier_id ?? null;

  return {
    serviceable: companies.length > 0,
    recommendedCourierId: recommendedId,
    couriers: companies
      .map((c) => ({
        courierId: c.courier_company_id,
        name: c.courier_name,
        rate: Number(c.rate ?? c.freight_charge ?? 0),
        codCharges: Number(c.cod_charges ?? 0),
        estimatedDays: c.estimated_delivery_days ? Number(c.estimated_delivery_days) : null,
        etd: c.etd || null,
        rating: c.rating != null ? Number(c.rating) : null,
        isSurface: Boolean(c.is_surface),
        recommended: c.courier_company_id === recommendedId,
      }))
      .sort((a, b) => a.rate - b.rate),
  };
}

/* Step 4 — Order create (adhoc) -> Shiprocket order_id + shipment_id */
export const createAdhocOrder = (payload) =>
  shiprocketRequest("POST", "/orders/create/adhoc", { data: payload });

/* Step 5 — AWB assign -> awb_code + courier name */
export async function assignAwb(shipmentId, courierId) {
  const res = await shiprocketRequest("POST", "/courier/assign/awb", {
    data: { shipment_id: shipmentId, ...(courierId ? { courier_id: courierId } : {}) },
  });
  const d = res?.response?.data;
  if (res?.awb_assign_status !== 1 || !d?.awb_code) {
    throw new ShiprocketError(
      d?.awb_assign_error || res?.message || "AWB could not be assigned",
      { status: 422, details: res }
    );
  }
  return d;
}

/* Step 6 — Pickup request */
export async function generatePickup(shipmentId) {
  const res = await shiprocketRequest("POST", "/courier/generate/pickup", {
    data: { shipment_id: [shipmentId] },
  });
  if (res?.pickup_status !== 1) {
    throw new ShiprocketError(errorMessage(res?.response?.data || res, "Pickup could not be scheduled"), {
      status: 422,
      details: res,
    });
  }
  return res.response || {};
}

/* Step 7 — Manifest generate; Step 8 — manifest print (PDF url) */
export async function generateManifest(shipmentId) {
  return shiprocketRequest("POST", "/manifests/generate", { data: { shipment_id: [shipmentId] } });
}

export async function printManifest(shiprocketOrderId) {
  const res = await shiprocketRequest("POST", "/manifests/print", {
    data: { order_ids: [shiprocketOrderId] },
  });
  if (!res?.manifest_url) throw new ShiprocketError("Manifest PDF not available", { status: 422, details: res });
  return res.manifest_url;
}

/* Step 9 — Label (PDF url) */
export async function generateLabel(shipmentId) {
  const res = await shiprocketRequest("POST", "/courier/generate/label", {
    data: { shipment_id: [shipmentId] },
  });
  if (!res?.label_url) {
    throw new ShiprocketError(errorMessage(res?.response, "Label could not be generated"), {
      status: 422,
      details: res,
    });
  }
  return res.label_url;
}

/* Step 10 — Invoice (PDF url) */
export async function printInvoice(shiprocketOrderId) {
  const res = await shiprocketRequest("POST", "/orders/print/invoice", {
    data: { ids: [String(shiprocketOrderId)] },
  });
  if (!res?.invoice_url) throw new ShiprocketError("Invoice could not be generated", { status: 422, details: res });
  return res.invoice_url;
}

/* Step 11 — Tracking */
export async function trackAwb(awb) {
  const res = await shiprocketRequest("GET", `/courier/track/awb/${encodeURIComponent(awb)}`);
  return res?.tracking_data || null;
}

/* Cancel (Shiprocket order cancel = shipment + AWB bhi cancel) */
export const cancelOrder = (shiprocketOrderId) =>
  shiprocketRequest("POST", "/orders/cancel", { data: { ids: [Number(shiprocketOrderId)] } });
