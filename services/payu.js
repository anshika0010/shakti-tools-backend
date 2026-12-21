// services/payu.js — PayU hosted checkout (form POST) + verify + refund
// Docs: https://docs.payu.in
//
// .env:
//   PAYU_MERCHANT_KEY, PAYU_SALT
//   PAYU_BASE_URL     test: https://test.payu.in/_payment   live: https://secure.payu.in/_payment
//   PAYU_SUCCESS_URL  https://<domain>/api/payu/success   (PayU yahan POST karta hai)
//   PAYU_FAILURE_URL  https://<domain>/api/payu/failure
//   FRONTEND_URL      (optional) payment ke baad customer kahan jaaye; default = success URL ka domain
import crypto from "node:crypto";
import axios from "axios";

const env = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v.trim();
};

export const payuConfig = () => {
  const action = env("PAYU_BASE_URL");
  return {
    key: env("PAYU_MERCHANT_KEY"),
    salt: env("PAYU_SALT"),
    action,
    surl: env("PAYU_SUCCESS_URL"),
    furl: env("PAYU_FAILURE_URL"),
    // Verify / refund API — test ya live, payment URL ke hisaab se
    postservice: /test\.payu\.in/i.test(action)
      ? "https://test.payu.in/merchant/postservice.php?form=2"
      : "https://info.payu.in/merchant/postservice.php?form=2",
  };
};

export const frontendUrl = () => {
  if (process.env.FRONTEND_URL) return process.env.FRONTEND_URL.replace(/\/+$/, "");
  try {
    return new URL(env("PAYU_SUCCESS_URL")).origin;
  } catch {
    return "";
  }
};

const sha512 = (str) => crypto.createHash("sha512").update(str, "utf8").digest("hex");

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || "").toLowerCase());
  const y = Buffer.from(String(b || "").toLowerCase());
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// PayU amount hamesha 2 decimal wali string — hash mein bhi bilkul yahi jaati hai
export const formatAmount = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);

// Text fields se "|" hatao (hash ka separator hai)
const clean = (v, max = 100) => String(v ?? "").replace(/\|/g, " ").trim().slice(0, max);

/**
 * PayU payment page par bhejne ke liye form fields.
 * hash = sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT)
 */
export function buildPaymentForm({ txnid, amount, productinfo, firstname, email, phone, udf1 = "" }) {
  const { key, salt, action, surl, furl } = payuConfig();

  const fields = {
    key,
    txnid: clean(txnid, 25),
    amount: formatAmount(amount),
    productinfo: clean(productinfo, 100),
    firstname: clean(firstname, 60) || "Customer",
    email: clean(email, 100),
    phone: String(phone || "").replace(/\D/g, "").slice(-10),
    surl,
    furl,
    udf1: clean(udf1, 50),
    udf2: "",
    udf3: "",
    udf4: "",
    udf5: "",
  };

  const hashString = [
    key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email,
    fields.udf1, fields.udf2, fields.udf3, fields.udf4, fields.udf5,
    "", "", "", "", "",
    salt,
  ].join("|");

  return { action, fields: { ...fields, hash: sha512(hashString) } };
}

/**
 * PayU ke response (surl/furl POST) ka reverse hash check:
 * sha512([additionalCharges|]SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
 */
export function verifyResponseHash(body) {
  const { key, salt } = payuConfig();
  if (!body?.hash || body.key !== key) return false;

  const parts = [
    salt, body.status ?? "",
    "", "", "", "", "",
    body.udf5 ?? "", body.udf4 ?? "", body.udf3 ?? "", body.udf2 ?? "", body.udf1 ?? "",
    body.email ?? "", body.firstname ?? "", body.productinfo ?? "",
    body.amount ?? "", body.txnid ?? "", key,
  ];
  if (body.additionalCharges) parts.unshift(body.additionalCharges);

  return safeEqual(sha512(parts.join("|")), body.hash);
}

// Postservice API (verify / refund): hash = sha512(key|command|var1|SALT)
async function postservice(command, vars) {
  const { key, salt, postservice: url } = payuConfig();
  const form = new URLSearchParams({
    key,
    command,
    hash: sha512(`${key}|${command}|${vars.var1}|${salt}`),
    ...vars,
  });

  const { data } = await axios.post(url, form.toString(), {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    timeout: 20000,
  });
  return typeof data === "string" ? JSON.parse(data) : data;
}

/**
 * PayU se asli status pucho (browser ka POST fake bhi ho sakta hai, isliye ye zaroori hai).
 * Ek saath kai txnid: ["ORD1", "ORD2"] -> { ORD1: {...}, ORD2: {...} }
 */
export async function verifyPayments(txnids) {
  const list = (Array.isArray(txnids) ? txnids : [txnids]).filter(Boolean);
  if (!list.length) return {};
  const res = await postservice("verify_payment", { var1: list.join("|") });
  return res?.transaction_details || {};
}

export async function verifyPayment(txnid) {
  const details = await verifyPayments([txnid]);
  const t = details[txnid];
  if (!t || t.status === "Not Found") return null;
  return {
    status: String(t.status || "").toLowerCase(), // success | failure | pending
    mihpayid: t.mihpayid ? String(t.mihpayid) : null,
    amount: Number(t.amt ?? t.transaction_amount ?? 0),
    mode: t.mode || null,
    raw: t,
  };
}

/** Refund — mihpayid, apna unique token, amount */
export async function refundPayment({ mihpayid, amount, tokenId }) {
  const res = await postservice("cancel_refund_transaction", {
    var1: String(mihpayid),
    var2: clean(tokenId, 23),
    var3: formatAmount(amount),
  });
  if (Number(res?.status) !== 1) {
    throw new Error(res?.msg || "PayU refund failed");
  }
  return { requestId: res.request_id ? String(res.request_id) : null, message: res.msg };
}
