// Order ke charges — ek hi jagah. Frontend (STAHS/src/lib/orderPricing.js) mein bhi yahi rules hain, sirf dikhane ke liye;
// asli amount hamesha yahin se banta hai.
//
// - Order value (coupon ke baad) ₹3000 se kam: ₹99 delivery; ₹3000 ya zyada: free delivery
// - Prepaid (online payment): order value (coupon ke baad) par 2% extra discount
// - COD: total ka 20% advance online (PayU), baaki delivery par
export const FREE_DELIVERY_THRESHOLD = 3000;
export const DELIVERY_CHARGE = 0; // TESTING — wapas 99 karna hai
export const PREPAID_DISCOUNT_PERCENT = 99;
export const COD_ADVANCE_PERCENT = 20;

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export function calculateOrderCharges({ subtotal, couponDiscount = 0, paymentMethod }) {
  const isCOD = paymentMethod === "COD";
  const itemsValue = Math.max(0, round2(subtotal - couponDiscount));

  const deliveryCharge = itemsValue >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_CHARGE;
  // Discount sirf items par, delivery charge par nahi
  const prepaidDiscount = isCOD ? 0 : round2((itemsValue * PREPAID_DISCOUNT_PERCENT) / 100);
  const totalAmount = round2(itemsValue + deliveryCharge - prepaidDiscount);

  // Online abhi kitna lena hai / delivery par kitna
  const advanceAmount = isCOD ? round2((totalAmount * COD_ADVANCE_PERCENT) / 100) : totalAmount;

  return {
    isCOD,
    deliveryCharge,
    prepaidDiscount,
    totalAmount,
    advanceAmount,
    remainingAmount: round2(totalAmount - advanceAmount),
  };
}
