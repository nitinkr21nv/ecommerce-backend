const env = require('../config/env');
const Cart = require('../models/Cart');
const Coupon = require('../models/Coupon');
const { roundMoney } = require('../utils/response');

async function evaluateCoupon(code, subtotal) {
  if (!code) {
    return { valid: false, coupon: null, discountAmount: 0, reason: null };
  }

  const normalized = String(code).trim().toUpperCase();
  const coupon = await Coupon.findOne({ code: normalized });

  if (!coupon) {
    return { valid: false, coupon: null, discountAmount: 0, reason: 'Coupon code not found' };
  }
  if (!coupon.is_active) {
    return { valid: false, coupon, discountAmount: 0, reason: 'Coupon is currently inactive' };
  }
  if (coupon.expires_at && coupon.expires_at.getTime() < Date.now()) {
    return { valid: false, coupon, discountAmount: 0, reason: 'Coupon has expired' };
  }
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) {
    return { valid: false, coupon, discountAmount: 0, reason: 'Coupon usage limit reached' };
  }
  if (subtotal < coupon.min_order_amount) {
    return {
      valid: false,
      coupon,
      discountAmount: 0,
      reason: `Minimum order amount of ₹${coupon.min_order_amount} required for ${coupon.code}`,
    };
  }

  let discount =
    coupon.discount_type === 'percent'
      ? (subtotal * coupon.discount_value) / 100
      : coupon.discount_value;

  if (coupon.discount_type === 'percent' && coupon.max_discount !== null) {
    discount = Math.min(discount, coupon.max_discount);
  }
  discount = Math.min(discount, subtotal);

  return {
    valid: true,
    coupon,
    discountAmount: roundMoney(discount),
    reason: null,
  };
}

async function computeCartSummary(userId) {
  const cart = await Cart.findOne({ user: userId }).populate('items.product');

  if (!cart) {
    return {
      items: [],
      item_count: 0,
      total_quantity: 0,
      subtotal: 0,
      discount_amount: 0,
      shipping_fee: 0,
      tax_amount: 0,
      total_amount: 0,
      free_shipping_threshold: env.freeShippingThreshold,
      amount_to_free_shipping: 0,
      coupon: null,
    };
  }

  let subtotal = 0;
  let totalQuantity = 0;
  const items = [];

  for (const entry of cart.items) {
    const p = entry.product;
    if (!p) continue;

    const lineTotal = roundMoney(p.price * entry.quantity);
    subtotal = roundMoney(subtotal + lineTotal);
    totalQuantity += entry.quantity;

    let availabilityWarning = null;
    if (!p.is_active) {
      availabilityWarning = 'Product is no longer available';
    } else if (p.stock === 0) {
      availabilityWarning = 'Out of stock';
    } else if (entry.quantity > p.stock) {
      availabilityWarning = `Only ${p.stock} left in stock`;
    }

    items.push({
      cart_item_id: String(entry._id),
      product_id: String(p._id),
      sku: p.sku,
      name: p.name,
      brand: p.brand,
      category: p.category,
      image_url: p.image_url,
      unit_price: roundMoney(p.price),
      mrp: p.mrp ? roundMoney(p.mrp) : roundMoney(p.price),
      quantity: entry.quantity,
      stock: p.stock,
      is_active: Boolean(p.is_active),
      line_total: lineTotal,
      availability_warning: availabilityWarning,
    });
  }

  const couponEval =
    items.length > 0 && cart.coupon_code
      ? await evaluateCoupon(cart.coupon_code, subtotal)
      : { valid: false, coupon: null, discountAmount: 0, reason: null };

  const discountAmount = couponEval.valid ? couponEval.discountAmount : 0;
  const discountedSubtotal = roundMoney(Math.max(0, subtotal - discountAmount));

  const shippingFee =
    items.length === 0 || discountedSubtotal >= env.freeShippingThreshold
      ? 0
      : roundMoney(env.flatShippingFee);

  const taxAmount = roundMoney(discountedSubtotal * env.taxRate);
  const totalAmount = roundMoney(discountedSubtotal + shippingFee + taxAmount);

  return {
    items,
    item_count: items.length,
    total_quantity: totalQuantity,
    subtotal,
    discount_amount: discountAmount,
    shipping_fee: shippingFee,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    free_shipping_threshold: env.freeShippingThreshold,
    amount_to_free_shipping:
      items.length === 0 || discountedSubtotal >= env.freeShippingThreshold
        ? 0
        : roundMoney(env.freeShippingThreshold - discountedSubtotal),
    coupon: cart.coupon_code
      ? {
          code: cart.coupon_code,
          valid: couponEval.valid,
          description: couponEval.coupon?.description || '',
          reason: couponEval.reason,
        }
      : null,
  };
}

module.exports = {
  evaluateCoupon,
  computeCartSummary,
};
