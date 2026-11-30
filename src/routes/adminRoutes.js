const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const InventoryLog = require('../models/InventoryLog');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { BadRequestError, NotFoundError } = require('../utils/errors');
const { sendSuccess, roundMoney } = require('../utils/response');

const router = express.Router();
router.use(authenticate, authorize('admin'));

const restockSchema = z.object({
  quantity: z.coerce.number().int().min(1, 'Restock quantity must be at least 1').max(10000),
  reason: z.string().trim().max(200).optional().default('Manual inventory restock'),
});

// GET /api/admin/dashboard
router.get('/dashboard', async (_req, res, next) => {
  try {
    const [allOrders, products, customerCount] = await Promise.all([
      Order.find({}).sort({ created_at: -1, _id: -1 }).lean(),
      Product.find({}).lean(),
      User.countDocuments({ role: 'customer' }),
    ]);

    let totalRevenue = 0;
    let pendingOrders = 0;
    let processingOrders = 0;
    let shippedOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;

    const categoryStats = new Map();
    const productSales = new Map();
    const productCategoryById = new Map(products.map((p) => [String(p._id), p.category]));

    for (const o of allOrders) {
      if (o.status !== 'Cancelled') {
        totalRevenue += o.total_amount || 0;
        for (const item of o.items || []) {
          const cat = productCategoryById.get(item.product_id) || 'Accessories';
          const prevCat = categoryStats.get(cat) || { category: cat, revenue: 0, units_sold: 0 };
          prevCat.revenue = roundMoney(prevCat.revenue + item.line_total);
          prevCat.units_sold += item.quantity;
          categoryStats.set(cat, prevCat);

          const pKey = item.product_sku || item.product_name;
          const prevProd = productSales.get(pKey) || {
            product_id: item.product_id,
            product_name: item.product_name,
            product_sku: item.product_sku,
            units_sold: 0,
            total_revenue: 0,
          };
          prevProd.units_sold += item.quantity;
          prevProd.total_revenue = roundMoney(prevProd.total_revenue + item.line_total);
          productSales.set(pKey, prevProd);
        }
      }
      if (o.status === 'Pending') pendingOrders++;
      else if (o.status === 'Processing') processingOrders++;
      else if (o.status === 'Shipped') shippedOrders++;
      else if (o.status === 'Delivered') deliveredOrders++;
      else if (o.status === 'Cancelled') cancelledOrders++;
    }

    const activeProducts = products.filter((p) => p.is_active);
    const lowStockProducts = activeProducts
      .filter((p) => p.stock <= (p.low_stock_threshold ?? 10))
      .sort((a, b) => a.stock - b.stock);

    const inventoryAlerts = lowStockProducts.slice(0, 10).map((p) => ({
      id: String(p._id),
      sku: p.sku,
      name: p.name,
      category: p.category,
      stock: p.stock,
      low_stock_threshold: p.low_stock_threshold ?? 10,
      price: roundMoney(p.price),
      image_url: p.image_url,
      level:
        p.stock === 0
          ? 'Out of Stock'
          : p.stock <= Math.ceil((p.low_stock_threshold ?? 10) / 2)
            ? 'Low'
            : 'Medium',
    }));

    const recentOrders = allOrders.slice(0, 8).map((o) => ({
      id: String(o._id),
      order_number: o.order_number,
      total_amount: roundMoney(o.total_amount),
      status: o.status,
      payment_method: o.payment_method,
      payment_status: o.payment_status,
      created_at: o.created_at,
      customer_name: o.customer_name,
      customer_email: o.customer_email,
      primary_product: o.items?.[0]?.product_name || 'Items',
      item_count: o.items?.length || 0,
    }));

    return sendSuccess(res, 200, 'Admin dashboard analytics fetched', {
      kpis: {
        total_revenue: roundMoney(totalRevenue),
        total_orders: allOrders.length,
        pending_orders: pendingOrders,
        processing_orders: processingOrders,
        shipped_orders: shippedOrders,
        delivered_orders: deliveredOrders,
        cancelled_orders: cancelledOrders,
        active_products: activeProducts.length,
        low_stock_count: lowStockProducts.length,
        out_of_stock_count: activeProducts.filter((p) => p.stock === 0).length,
        total_customers: customerCount,
      },
      recent_orders: recentOrders,
      inventory_alerts: inventoryAlerts,
      revenue_by_category: Array.from(categoryStats.values()).sort((a, b) => b.revenue - a.revenue),
      top_products: Array.from(productSales.values())
        .sort((a, b) => b.units_sold - a.units_sold)
        .slice(0, 5),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/customers
router.get('/customers', async (_req, res, next) => {
  try {
    const [customers, orders] = await Promise.all([
      User.find({ role: 'customer' }).lean(),
      Order.find({}).lean(),
    ]);

    const orderAgg = new Map();
    for (const o of orders) {
      const key = String(o.customer);
      const curr = orderAgg.get(key) || { order_count: 0, total_spent: 0, last_order_at: null };
      curr.order_count += 1;
      if (o.status !== 'Cancelled') {
        curr.total_spent = roundMoney(curr.total_spent + o.total_amount);
      }
      if (!curr.last_order_at || new Date(o.created_at) > new Date(curr.last_order_at)) {
        curr.last_order_at = o.created_at;
      }
      orderAgg.set(key, curr);
    }

    const enriched = customers
      .map((c) => {
        const stats = orderAgg.get(String(c._id)) || { order_count: 0, total_spent: 0, last_order_at: null };
        return {
          id: String(c._id),
          name: c.name,
          email: c.email,
          phone: c.phone || '',
          shipping_address: c.shipping_address || '',
          created_at: c.created_at,
          ...stats,
        };
      })
      .sort((a, b) => b.total_spent - a.total_spent);

    return sendSuccess(res, 200, 'Customers fetched', { customers: enriched });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/inventory/alerts
router.get('/inventory/alerts', async (_req, res, next) => {
  try {
    const products = await Product.find({ is_active: true }).sort({ stock: 1 }).lean();
    const alerts = products
      .filter((p) => p.stock <= (p.low_stock_threshold ?? 10))
      .map((p) => ({
        id: String(p._id),
        sku: p.sku,
        name: p.name,
        category: p.category,
        stock: p.stock,
        low_stock_threshold: p.low_stock_threshold ?? 10,
        price: roundMoney(p.price),
        image_url: p.image_url,
        level:
          p.stock === 0
            ? 'Out of Stock'
            : p.stock <= Math.ceil((p.low_stock_threshold ?? 10) / 2)
              ? 'Low'
              : 'Medium',
      }));

    return sendSuccess(res, 200, 'Inventory alerts fetched', { alerts });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/admin/inventory/:productId/restock
router.patch('/inventory/:productId/restock', validate(restockSchema), async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const { quantity, reason } = req.body;
    const product = await Product.findByIdAndUpdate(
      productId,
      { $inc: { stock: quantity } },
      { new: true }
    );
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    await InventoryLog.create({
      product: product._id,
      product_name: product.name,
      change_amount: quantity,
      stock_before: product.stock - quantity,
      stock_after: product.stock,
      reason,
      actor: req.user._id,
      actor_name: req.user.name,
    });

    return sendSuccess(res, 200, `Restocked "${product.name}" (+${quantity} units)`, {
      product,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/inventory/logs
router.get('/inventory/logs', async (_req, res, next) => {
  try {
    const logs = await InventoryLog.find({}).sort({ created_at: -1, _id: -1 }).limit(50);
    return sendSuccess(res, 200, 'Inventory audit logs fetched', { logs });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
