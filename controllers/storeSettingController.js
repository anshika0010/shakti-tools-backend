import prisma from "../prisma/client.js";
import { getOrSet, invalidate } from "../lib/cache.js";
import { keys } from "../lib/keys.js";

// Admin ne abhi tak kuch save nahi kiya to ye values jaati hain
// (site par pehle se jo hard-coded thi, wahi) — taaki kuch khaali na dikhe.
export const DEFAULT_STORE_SETTINGS = {
  storeName: "Shakti Tools & Hardware Store®",
  phone: "+919899588444",
  phoneDisplay: "+91 98995 88444",
  whatsapp: "919899588444",
  email: "sths303@gmail.com",
  streetAddress: "303 & 584, Old Lajpat Rai Market, Chandni Chowk",
  city: "Delhi",
  state: "DL",
  postalCode: "110006",
  country: "IN",
  latitude: 28.657306,
  longitude: 77.235805,
  mapUrl: "",
  openingHours: [],
  socialLinks: { facebook: "", instagram: "", youtube: "", twitter: "", linkedin: "" },
};

export const WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SOCIAL_KEYS = Object.keys(DEFAULT_STORE_SETTINGS.socialLinks);
const TEXT_FIELDS = [
  "storeName", "phone", "phoneDisplay", "whatsapp", "email",
  "streetAddress", "city", "state", "postalCode", "country", "mapUrl",
];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SETTINGS_TTL = 3600; // 1 ghanta; save karte hi cache saaf hota hai

// DB row + defaults milakar ek poora object (null/khaali fields default se bharo)
const toPublic = (row) => {
  const out = { ...DEFAULT_STORE_SETTINGS };
  if (!row) return out;

  for (const f of TEXT_FIELDS) if (row[f] != null) out[f] = row[f];
  if (row.latitude != null) out.latitude = row.latitude;
  if (row.longitude != null) out.longitude = row.longitude;
  if (Array.isArray(row.openingHours)) out.openingHours = row.openingHours;
  if (row.socialLinks && typeof row.socialLinks === "object") {
    out.socialLinks = { ...DEFAULT_STORE_SETTINGS.socialLinks, ...row.socialLinks };
  }
  out.updatedAt = row.updatedAt;
  return out;
};

const loadSettings = () =>
  getOrSet(keys.storeSettings(), SETTINGS_TTL, async () =>
    toPublic(await prisma.storeSetting.findUnique({ where: { id: 1 } }))
  );

// Public — GET /api/settings
export const getStoreSettings = async (req, res) => {
  try {
    res.json({ success: true, settings: await loadSettings() });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const cleanUrl = (v) => {
  const s = String(v || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) throw new Error(`Link must start with http:// or https:// — "${s}"`);
  return s.slice(0, 500);
};

const cleanCoord = (v, max, label) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > max) throw new Error(`${label} is not valid`);
  return n;
};

// Admin — PUT /api/settings
export const updateStoreSettings = async (req, res) => {
  try {
    const body = req.body || {};
    const data = {};

    for (const f of TEXT_FIELDS) {
      if (body[f] === undefined) continue;
      const v = String(body[f] ?? "").trim();
      if (v.length > 300) throw new Error(`${f} is too long (max 300 characters)`);
      data[f] = v || null;
    }

    if (data.email && !EMAIL_RE.test(data.email)) throw new Error("Email is not valid");
    if (data.phone) data.phone = data.phone.replace(/[^\d+]/g, "");
    if (data.whatsapp) data.whatsapp = data.whatsapp.replace(/\D/g, "");
    if (data.mapUrl) data.mapUrl = cleanUrl(data.mapUrl);

    if (body.latitude !== undefined) data.latitude = cleanCoord(body.latitude, 90, "Latitude");
    if (body.longitude !== undefined) data.longitude = cleanCoord(body.longitude, 180, "Longitude");

    if (body.openingHours !== undefined) {
      if (!Array.isArray(body.openingHours)) throw new Error("Opening hours must be a list");
      data.openingHours = body.openingHours
        .filter((h) => WEEK_DAYS.includes(h?.day))
        .map((h) => {
          const closed = Boolean(h.closed);
          if (!closed && (!TIME_RE.test(h.open) || !TIME_RE.test(h.close))) {
            throw new Error(`${h.day}: open and close time are required (HH:MM)`);
          }
          if (!closed && h.open >= h.close) throw new Error(`${h.day}: close time must be after open time`);
          return closed ? { day: h.day, closed: true } : { day: h.day, open: h.open, close: h.close, closed: false };
        })
        .sort((a, b) => WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day));
    }

    if (body.socialLinks !== undefined) {
      const links = body.socialLinks || {};
      data.socialLinks = Object.fromEntries(SOCIAL_KEYS.map((k) => [k, cleanUrl(links[k])]));
    }

    const row = await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: data,
      create: { id: 1, ...data },
    });

    await invalidate(keys.storeSettings());
    res.json({ success: true, message: "Store settings saved", settings: toPublic(row) });
  } catch (error) {
    // Validation errors (throw new Error) 400; Prisma/DB errors 500
    const isValidation = !error.code && !error.clientVersion;
    res.status(isValidation ? 400 : 500).json({ success: false, message: error.message });
  }
};
