// Website (Next.js) ko batao ki products badle hain, taaki home / shop page ka
// cache turant saaf ho aur cards par naya price dikhe.
//
// .env:
//   FRONTEND_URL        https://www.shaktitoolsandhardwarestore.com   (bina "/" ke)
//   REVALIDATE_SECRET   koi lambi random string — website ke .env mein bhi same
//
// Dono set na hon to kuch nahi hota (local / test mein bhi safe).

let timer = null;

const send = async () => {
  const base = (process.env.FRONTEND_URL || "").trim().replace(/\/+$/, "");
  const secret = (process.env.REVALIDATE_SECRET || "").trim();
  if (!base || !secret) return;

  try {
    const res = await fetch(`${base}/api/revalidate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-revalidate-secret": secret,
      },
      body: JSON.stringify({ tags: ["products"] }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) console.error("[revalidate frontend]", res.status);
  } catch (e) {
    console.error("[revalidate frontend]", e.message);
  }
};

// Ek saath kai changes (bulk edit) ho to 1 second baad sirf ek call
export function revalidateFrontend() {
  clearTimeout(timer);
  timer = setTimeout(send, 1000);
}
