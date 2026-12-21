// Order ke charges — ek hi jagah. Frontend (STAHS/src/lib/orderPricing.js) mein bhi yahi rules hain, sirf dikhane ke liye;
// asli amount hamesha yahin se banta hai.
//
// - Delivery: abhi sab orders par FREE (DELIVERY_CHARGE = 0). Wapas chalu karna ho to
//   DELIVERY_CHARGE = 99 kar do — ₹3000 se kam ke order par lagega, ₹3000+ par free.
// - Prepaid (online payment): order value (coupon ke baad) par 5% extra discount
// - COD: koi advance nahi, poora amount delivery par
export const FREE_DELIVERY_THRESHOLD = 3000;
export const DELIVERY_CHARGE = 0;
export const PREPAID_DISCOUNT_PERCENT = 5;

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export function calculateOrderCharges({ subtotal, couponDiscount = 0, paymentMethod }) {
  const isCOD = paymentMethod === "COD";
  const itemsValue = Math.max(0, round2(subtotal - couponDiscount));

  const deliveryCharge = itemsValue >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_CHARGE;
  // 5% sirf items par, delivery charge par nahi
  const prepaidDiscount = isCOD ? 0 : round2((itemsValue * PREPAID_DISCOUNT_PERCENT) / 100);
  const totalAmount = round2(itemsValue + deliveryCharge - prepaidDiscount);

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
