// Order ke charges — ek hi jagah. Frontend (STAHS/src/lib/orderPricing.js) mein bhi yahi rules hain, sirf dikhane ke liye;
// asli amount hamesha yahin se banta hai.
//
// - Order value (coupon ke baad) ₹3000 se kam: ₹99 delivery; ₹3000 ya zyada: free delivery
// - Prepaid (online payment): ₹30 extra discount
// - COD: koi advance nahi, poora amount delivery par
export const FREE_DELIVERY_THRESHOLD = 3000;
export const DELIVERY_CHARGE = 99;
export const PREPAID_DISCOUNT = 30;

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export function calculateOrderCharges({ subtotal, couponDiscount = 0, paymentMethod }) {
  const isCOD = paymentMethod === "COD";
  const itemsValue = Math.max(0, round2(subtotal - couponDiscount));

  const deliveryCharge = itemsValue >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_CHARGE;
  const beforePrepaid = round2(itemsValue + deliveryCharge);
  const prepaidDiscount = isCOD ? 0 : Math.min(PREPAID_DISCOUNT, beforePrepaid);
  const totalAmount = round2(beforePrepaid - prepaidDiscount);

  return {
    isCOD,
    deliveryCharge,
    prepaidDiscount,
    totalAmount,
    // Online abhi kitna lena hai / delivery par kitna
    advanceAmount: isCOD ? 0 : totalAmount,
    remainingAmount: isCOD ? totalAmount : 0,
  };
}
