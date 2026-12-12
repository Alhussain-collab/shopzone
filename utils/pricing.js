const SHIPPING_FEE = 15;
const FREE_SHIPPING_FROM = 300;
const round2 = (n) => Math.round(n * 100) / 100;

// items: [{price, quantity}], coupon: {code, percent} | null
function calcTotals(items, coupon) {
  const subtotal = round2(items.reduce((s, i) => s + Number(i.price) * i.quantity, 0));
  const discount = coupon ? round2((subtotal * coupon.percent) / 100) : 0;
  const afterDiscount = round2(subtotal - discount);
  const shipping = afterDiscount === 0 ? 0 : afterDiscount >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
  const total = round2(afterDiscount + shipping);
  return { subtotal, discount, shipping, total };
}

module.exports = { calcTotals, round2, SHIPPING_FEE, FREE_SHIPPING_FROM };
