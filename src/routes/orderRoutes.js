const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Cart = require('../models/Cart');
const Coupon = require('../models/Coupon');
const InventoryLog = require('../models/InventoryLog');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { computeCartSummary, evaluateCoupon } = require('../services/cartService');
const {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} = require('../utils/errors');
const { sendSuccess, roundMoney } = require('../utils/response');

const router = express.Router();
router.use(authenticate);

const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];

const placeOrderSchema = z.object({
  shipping_address: z.string().trim().max(300).optional(),
  payment_method: z.enum(['COD', 'UPI', 'Card', 'NetBanking']).optional().default('UPI'),
  notes: z.string().trim().max(500).optional().default(''),
  coupon_code: z.string().trim().max(30).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(300).optional().default(''),
});

const listOrdersQuerySchema = z.object({
  status: z.enum(['All', ...ORDER_STATUSES]).optional().default('All'),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

async function generateNextOrderNumber() {
  const orders = await Order.find({}, { order_number: 1 }).lean();
  let maxNum = 1079;
  for (const o of orders) {
    const parsed = Number(String(o.order_number || '').replace('#', ''));
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return `#${maxNum + 1}`;
}

async function restoreOrderInventory(order, actor, reason) {
  for (const item of order.items) {
    if (!item.product) continue;
    const updatedProd = await Product.findByIdAndUpdate(
      item.product,
      { $inc: { stock: item.quantity } },
      { new: true }
    );
    if (updatedProd) {
      await InventoryLog.create({
        product: updatedProd._id,
        product_name: updatedProd.name,
        change_amount: item.quantity,
        stock_before: updatedProd.stock - item.quantity,
        stock_after: updatedProd.stock,
        reason: `${reason} (${order.order_number})`,
        actor: actor._id,
        actor_name: actor.name,
      });
    }
  }
}

// POST /api/orders - Place an order from the authenticated user's cart
router.post('/', validate(placeOrderSchema), async (req, res, next) => {
  try {
    const { payment_method, notes, coupon_code } = req.body;
    const shippingAddress =
      (req.body.shipping_address && req.body.shipping_address.trim()) ||
      req.user.shipping_address ||
      'Standard Delivery Address';

    if (coupon_code) {
      const preCheck = await computeCartSummary(req.user._id);
      const evalResult = await evaluateCoupon(coupon_code, preCheck.subtotal);
      if (!evalResult.valid) {
        throw new BadRequestError(evalResult.reason || 'Invalid coupon code');
      }
      await Cart.findOneAndUpdate(
        { user: req.user._id },
        { $set: { coupon_code: evalResult.coupon.code } },
        { upsert: true }
      );
    }

    const cart = await computeCartSummary(req.user._id);
    if (cart.items.length === 0) {
      throw new BadRequestError('Cannot place an order with an empty cart');
    }

    // Atomically verify and deduct stock for each item; roll back earlier deductions if any item fails
    const deducted = [];
    try {
      for (const item of cart.items) {
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: item.product_id, is_active: true, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true }
        );

        if (!updatedProduct) {
          const current = await Product.findById(item.product_id);
          if (!current || !current.is_active) {
            throw new BadRequestError(`"${item.name}" is no longer available for purchase`);
          }
          throw new BadRequestError(
            `Insufficient stock for "${current.name}": requested ${item.quantity}, available ${current.stock}`
          );
        }

        deducted.push({
          product: updatedProduct,
          quantity: item.quantity,
          stockBefore: updatedProduct.stock + item.quantity,
          stockAfter: updatedProduct.stock,
        });
      }
    } catch (stockErr) {
      // Roll back any stock already deducted in this attempt
      for (const d of deducted) {
        await Product.findByIdAndUpdate(d.product._id, { $inc: { stock: d.quantity } });
      }
      throw stockErr;
    }

    const orderNumber = await generateNextOrderNumber();
    const appliedCouponCode = cart.coupon?.valid ? cart.coupon.code : null;
    const paymentStatus = payment_method === 'COD' ? 'Pending' : 'Paid';

    const orderItems = cart.items.map((item) => ({
      product: item.product_id,
      product_id: item.product_id,
      product_name: item.name,
      product_sku: item.sku,
      product_image_url: item.image_url,
      unit_price: roundMoney(item.unit_price),
      quantity: item.quantity,
      line_total: roundMoney(item.line_total),
    }));

    const order = await Order.create({
      order_number: orderNumber,
      customer: req.user._id,
      customer_name: req.user.name,
      customer_email: req.user.email,
      items: orderItems,
      subtotal: cart.subtotal,
      discount_amount: cart.discount_amount,
      shipping_fee: cart.shipping_fee,
      tax_amount: cart.tax_amount,
      total_amount: cart.total_amount,
      coupon_code: appliedCouponCode,
      status: 'Pending',
      payment_method,
      payment_status: paymentStatus,
      shipping_address: shippingAddress,
      notes,
      status_history: [
        {
          status: 'Pending',
          note: 'Order placed by customer',
          changed_by: req.user._id,
          changed_by_name: req.user.name,
        },
      ],
    });

    await InventoryLog.insertMany(
      deducted.map((d) => ({
        product: d.product._id,
        product_name: d.product.name,
        change_amount: -d.quantity,
        stock_before: d.stockBefore,
        stock_after: d.stockAfter,
        reason: `Order placed (${orderNumber})`,
        actor: req.user._id,
        actor_name: req.user.name,
      }))
    );

    if (appliedCouponCode) {
      await Coupon.findOneAndUpdate(
        { code: appliedCouponCode },
        { $inc: { used_count: 1 } }
      );
    }

    await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { items: [], coupon_code: null } }
    );

    return sendSuccess(res, 201, `Order ${order.order_number} placed successfully`, {
      order,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/orders/my-orders
router.get('/my-orders', validate(listOrdersQuerySchema, 'query'), async (req, res, next) => {
  try {
    const { status, page, limit } = req.query;
    const filter = { customer: req.user._id };
    if (status && status !== 'All') {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter).sort({ created_at: -1, _id: -1 }).skip(skip).limit(limit),
    ]);

    return sendSuccess(
      res,
      200,
      'Your orders fetched',
      { orders },
      {
        pagination: {
          total,
          page,
          limit,
          total_pages: Math.ceil(total / limit) || 1,
        },
      }
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/orders (Admin)
router.get('/', authorize('admin'), validate(listOrdersQuerySchema, 'query'), async (req, res, next) => {
  try {
    const { status, search, page, limit } = req.query;
    const filter = {};
    if (status && status !== 'All') {
      filter.status = status;
    }
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ order_number: regex }, { customer_name: regex }, { customer_email: regex }];
    }

    const skip = (page - 1) * limit;
    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter).sort({ created_at: -1, _id: -1 }).skip(skip).limit(limit),
    ]);

    return sendSuccess(
      res,
      200,
      'All orders fetched',
      { orders },
      {
        pagination: {
          total,
          page,
          limit,
          total_pages: Math.ceil(total / limit) || 1,
        },
      }
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/orders/:id
router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid order ID');
    }
    const order = await Order.findById(req.params.id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (String(order.customer) !== String(req.user._id) && req.user.role !== 'admin') {
      throw new ForbiddenError('You can only view your own orders');
    }
    return sendSuccess(res, 200, 'Order details fetched', { order });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/orders/:id/cancel
router.patch('/:id/cancel', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid order ID');
    }
    const order = await Order.findById(req.params.id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (String(order.customer) !== String(req.user._id) && req.user.role !== 'admin') {
      throw new ForbiddenError('You can only cancel your own orders');
    }
    if (!['Pending', 'Processing'].includes(order.status)) {
      throw new BadRequestError(`Cannot cancel an order that is already ${order.status}`);
    }

    await restoreOrderInventory(order, req.user, 'Order cancelled - stock restored');
    order.status = 'Cancelled';
    if (order.payment_status === 'Paid') {
      order.payment_status = 'Refunded';
    }
    order.status_history.push({
      status: 'Cancelled',
      note: 'Cancelled by user; inventory restored',
      changed_by: req.user._id,
      changed_by_name: req.user.name,
    });
    await order.save();

    return sendSuccess(res, 200, `Order ${order.order_number} cancelled`, { order });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/orders/:id/status (Admin)
router.patch('/:id/status', authorize('admin'), validate(updateStatusSchema), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid order ID');
    }
    const { status, note } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (order.status === 'Cancelled' && status !== 'Cancelled') {
      throw new BadRequestError('Cannot change status of a Cancelled order');
    }
    if (order.status === 'Delivered' && status !== 'Delivered') {
      throw new BadRequestError('Cannot revert a Delivered order');
    }

    if (order.status === status) {
      return sendSuccess(res, 200, `Order ${order.order_number} is already ${status}`, { order });
    }

    if (status === 'Cancelled') {
      await restoreOrderInventory(order, req.user, 'Admin cancelled order - stock restored');
      if (order.payment_status === 'Paid') {
        order.payment_status = 'Refunded';
      }
    } else if (status === 'Delivered') {
      order.payment_status = 'Paid';
    }

    order.status = status;
    order.status_history.push({
      status,
      note: note || `Status updated to ${status}`,
      changed_by: req.user._id,
      changed_by_name: req.user.name,
    });
    await order.save();

    return sendSuccess(res, 200, `Order ${order.order_number} updated to ${status}`, { order });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
