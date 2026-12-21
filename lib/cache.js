import redis from "../config/redis.js";
import { keys } from "./keys.js";
import { revalidateFrontend } from "./revalidateFrontend.js";

const ON = process.env.CACHE_ENABLED !== "false";

export async function getOrSet(key, ttl, fetcher) {
  if (!ON) return fetcher();

  try {
    const hit = await redis.get(key);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    console.error("[cache read]", e.message);
  }

  const data = await fetcher();

  try {
    await redis.set(key, JSON.stringify(data), "EX", ttl);
  } catch (e) {
    console.error("[cache write]", e.message);
  }

  return data;
}

export async function invalidate(...ks) {
  if (!ks.length) return;
  try { await redis.del(...ks); } catch (e) { console.error("[cache del]", e.message); }
}

export async function getListVersion() {
  try { return (await redis.get(keys.listVersion)) || "1"; } catch { return "1"; }
}

// Product add / edit / delete / status ke baad chalta hai
export async function bumpListVersion() {
  try { await redis.incr(keys.listVersion); } catch (e) { console.error("[cache bump]", e.message); }
  // Website ka cache bhi saaf karo (home / shop cards par naya price)
  revalidateFrontend();
}