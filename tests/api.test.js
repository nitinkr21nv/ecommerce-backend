const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Duplex } = require('node:stream');

process.env.NODE_ENV = 'test';
const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/copper_ecommerce_test';

const { connectDb, closeDb } = require('../src/db/database');
const { seedIfEmpty } = require('../src/db/seed');
const { createApp } = require('../src/app');
const User = require('../src/models/User');

let app;

class MockSocket extends Duplex {
  constructor() {
    super();
    this.remoteAddress = '127.0.0.1';
    this.writable = true;
    this.readable = true;
  }
  _read() {}
  _write(_chunk, _encoding, callback) {
    callback();
  }
  setTimeout() {}
  setNoDelay() {}
  setKeepAlive() {}
}

function request(path, { method = 'GET', token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new MockSocket();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = path;
    req.headers = {};

    let payload = null;
    if (body !== null) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(payload.length);
    }
    if (token) {
      req.headers.authorization = `Bearer ${token}`;
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.assignSocket(socket);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      origEnd(chunk, encoding, cb);
      const raw = Buffer.concat(chunks).toString('utf8');
      const splitIdx = raw.indexOf('\r\n\r\n');
      const bodyStr = splitIdx >= 0 ? raw.slice(splitIdx + 4) : raw;
      try {
        resolve({ status: res.statusCode, json: bodyStr ? JSON.parse(bodyStr) : {} });
      } catch {
        resolve({ status: res.statusCode, raw: bodyStr, json: {} });
      }
    };

    res.on('error', reject);
    app(req, res);

    process.nextTick(() => {
      if (payload) req.push(payload);
      req.push(null);
    });
  });
}

describe('Copper E-Commerce MongoDB API', () => {
  let adminToken;
  let customerToken;
  let secondCustomerToken;
  let createdProductId;

  before(async () => {
    const conn = await connectDb(TEST_MONGO_URI);
    await conn.dropDatabase();
    await seedIfEmpty({ force: true });
    app = createApp({ enableLogging: false });
  });

  after(async () => {
    await closeDb();
  });

  it('serves health check with MongoDB connected status', async () => {
    const health = await request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.success, true);
    assert.equal(health.json.database, 'mongodb:connected');
  });

  it('registers customer in MongoDB with bcrypt hash and prevents admin escalation', async () => {
    const escalated = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Hacker',
        email: 'hacker@example.com',
        password: 'Password@123',
        role: 'admin',
      },
    });
    assert.equal(escalated.status, 403);

    const reg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Aarav Mehta',
        email: 'aarav@example.com',
        password: 'Password@123',
        shipping_address: '100 Residency Road, Bengaluru',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.data.user.role, 'customer');
    assert.ok(reg.json.data.token);
    customerToken = reg.json.data.token;

    const dbUser = await User.findOne({ email: 'aarav@example.com' });
    assert.ok(dbUser);
    assert.notEqual(dbUser.password_hash, 'Password@123');
    assert.ok(dbUser.password_hash.startsWith('$2'));
  });

  it('logs in admin and customer and enforces JWT auth', async () => {
    const unauth = await request('/api/auth/me');
    assert.equal(unauth.status, 401);

    const badLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'shashwat@copper.store', password: 'WrongPassword' },
    });
    assert.equal(badLogin.status, 401);

    const adminLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'shashwat@copper.store', password: 'Admin@123' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.data.user.role, 'admin');
    adminToken = adminLogin.json.data.token;

    const priyaLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'priya@example.com', password: 'Customer@123' },
    });
    assert.equal(priyaLogin.status, 200);
    secondCustomerToken = priyaLogin.json.data.token;
  });

  it('enforces admin RBAC for product CRUD and supports search & filters', async () => {
    const forbiddenCreate = await request('/api/products', {
      method: 'POST',
      token: customerToken,
      body: {
        name: 'Forbidden Product',
        description: 'Should fail for customer',
        price: 500,
        category: 'Audio',
        stock: 5,
      },
    });
    assert.equal(forbiddenCreate.status, 403);

    const created = await request('/api/products', {
      method: 'POST',
      token: adminToken,
      body: {
        sku: 'SKU-TEST-99',
        name: 'Copper Desk Lamp',
        description: 'Warm LED architect desk lamp with USB-C port and touch dimmer.',
        price: 1500,
        mrp: 2199,
        category: 'Lighting',
        stock: 5,
        image_url: 'https://example.com/lamp.jpg',
      },
    });
    assert.equal(created.status, 201);
    createdProductId = created.json.data.product.id;
    assert.equal(created.json.data.product.price, 1500);

    const updated = await request(`/api/products/${createdProductId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { price: 1400, stock: 6 },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.data.product.price, 1400);
    assert.equal(updated.json.data.product.stock, 6);

    const filtered = await request('/api/products?search=Lamp&category=Lighting&minPrice=1000&maxPrice=2000');
    assert.equal(filtered.status, 200);
    assert.equal(filtered.json.data.products.length, 1);
    assert.equal(filtered.json.data.products[0].id, createdProductId);

    const detail = await request(`/api/products/${createdProductId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.data.product.name, 'Copper Desk Lamp');
  });

  it('manages cart, validates stock, applies coupons, and calculates totals on server', async () => {
    const overStock = await request('/api/cart', {
      method: 'POST',
      token: customerToken,
      body: { productId: createdProductId, quantity: 10 },
    });
    assert.equal(overStock.status, 400);

    const added = await request('/api/cart', {
      method: 'POST',
      token: customerToken,
      body: { productId: createdProductId, quantity: 2 },
    });
    assert.equal(added.status, 201);
    assert.equal(added.json.data.cart.subtotal, 2800);
    assert.equal(added.json.data.cart.total_amount, 2800);

    const couponApplied = await request('/api/cart/coupon', {
      method: 'POST',
      token: customerToken,
      body: { code: 'COPPER10' },
    });
    assert.equal(couponApplied.status, 200);
    assert.equal(couponApplied.json.data.cart.discount_amount, 280);
    assert.equal(couponApplied.json.data.cart.total_amount, 2520);

    const qtyUpdated = await request(`/api/cart/${createdProductId}`, {
      method: 'PATCH',
      token: customerToken,
      body: { quantity: 3 },
    });
    assert.equal(qtyUpdated.status, 200);
    assert.equal(qtyUpdated.json.data.cart.subtotal, 4200);
    assert.equal(qtyUpdated.json.data.cart.discount_amount, 420);
    assert.equal(qtyUpdated.json.data.cart.total_amount, 3780);
  });

  it('places order, deducts inventory, enforces ownership, and updates order status', async () => {
    const orderRes = await request('/api/orders', {
      method: 'POST',
      token: customerToken,
      body: { payment_method: 'UPI', shipping_address: '100 Residency Road, Bengaluru' },
    });
    assert.equal(orderRes.status, 201);
    const order = orderRes.json.data.order;
    assert.equal(order.status, 'Pending');
    assert.equal(order.total_amount, 3780);
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].quantity, 3);

    const prodAfter = await request(`/api/products/${createdProductId}`);
    assert.equal(prodAfter.json.data.product.stock, 3);

    const cartAfter = await request('/api/cart', { token: customerToken });
    assert.equal(cartAfter.json.data.cart.items.length, 0);

    const emptyOrder = await request('/api/orders', { method: 'POST', token: customerToken, body: {} });
    assert.equal(emptyOrder.status, 400);

    const forbiddenView = await request(`/api/orders/${order.id}`, { token: secondCustomerToken });
    assert.equal(forbiddenView.status, 403);

    const myOrders = await request('/api/orders/my-orders', { token: customerToken });
    assert.equal(myOrders.status, 200);
    assert.equal(myOrders.json.data.orders.length, 1);

    const forbiddenStatus = await request(`/api/orders/${order.id}/status`, {
      method: 'PATCH',
      token: customerToken,
      body: { status: 'Shipped' },
    });
    assert.equal(forbiddenStatus.status, 403);

    for (const status of ['Processing', 'Shipped', 'Delivered']) {
      const statusRes = await request(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        token: adminToken,
        body: { status },
      });
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.json.data.order.status, status);
    }
  });

  it('restores inventory when a customer cancels a pending order', async () => {
    await request('/api/cart', {
      method: 'POST',
      token: customerToken,
      body: { productId: createdProductId, quantity: 2 },
    });
    const orderRes = await request('/api/orders', { method: 'POST', token: customerToken, body: {} });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.json.data.order.id;

    let prod = await request(`/api/products/${createdProductId}`);
    assert.equal(prod.json.data.product.stock, 1);

    const cancelRes = await request(`/api/orders/${orderId}/cancel`, {
      method: 'PATCH',
      token: customerToken,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.data.order.status, 'Cancelled');

    prod = await request(`/api/products/${createdProductId}`);
    assert.equal(prod.json.data.product.stock, 3);
  });

  it('supports verified reviews, wishlist move-to-cart, admin dashboard, and delete', async () => {
    const rev = await request(`/api/products/${createdProductId}/reviews`, {
      method: 'POST',
      token: customerToken,
      body: { rating: 5, title: 'Awesome lamp', comment: 'Super bright and sturdy build!' },
    });
    assert.equal(rev.status, 201);
    assert.equal(rev.json.data.review.verified_purchase, true);
    assert.equal(rev.json.data.rating_avg, 5);

    const wish = await request(`/api/wishlist/${createdProductId}`, {
      method: 'POST',
      token: secondCustomerToken,
    });
    assert.equal(wish.status, 201);
    assert.equal(wish.json.data.saved, true);

    const moved = await request(`/api/wishlist/${createdProductId}/move-to-cart`, {
      method: 'POST',
      token: secondCustomerToken,
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.data.cart.items.length, 1);

    const dash = await request('/api/admin/dashboard', { token: adminToken });
    assert.equal(dash.status, 200);
    assert.ok(dash.json.data.kpis.total_revenue > 0);

    const restock = await request(`/api/admin/inventory/${createdProductId}/restock`, {
      method: 'PATCH',
      token: adminToken,
      body: { quantity: 10, reason: 'Supplier shipment arrived' },
    });
    assert.equal(restock.status, 200);
    assert.equal(restock.json.data.product.stock, 13);

    const del = await request(`/api/products/${createdProductId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(del.status, 200);

    const afterDel = await request(`/api/products/${createdProductId}`);
    assert.equal(afterDel.status, 404);
  });
});
