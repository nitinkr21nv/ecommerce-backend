const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { connectDb, closeDb } = require('./database');
const User = require('../models/User');
const Product = require('../models/Product');
const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const Review = require('../models/Review');
const Wishlist = require('../models/Wishlist');
const Cart = require('../models/Cart');
const InventoryLog = require('../models/InventoryLog');
const { catalogProducts } = require('./catalogData');

async function seedAdditionalProducts() {
  const ops = catalogProducts.map((p) => ({
    updateOne: {
      filter: { sku: p.sku },
      update: { $setOnInsert: { ...p, is_active: true } },
      upsert: true,
    },
  }));
  const result = await Product.bulkWrite(ops);
  return result.upsertedCount || 0;
}

async function seedIfEmpty({ force = false } = {}) {
  const existingUsers = await User.countDocuments();
  if (existingUsers > 0 && !force) {
    return false;
  }

  if (force) {
    await Promise.all([
      InventoryLog.deleteMany({}),
      Wishlist.deleteMany({}),
      Review.deleteMany({}),
      Order.deleteMany({}),
      Cart.deleteMany({}),
      Coupon.deleteMany({}),
      Product.deleteMany({}),
      User.deleteMany({}),
    ]);
  }

  const adminHash = await bcrypt.hash('Admin@123', env.bcryptSaltRounds);
  const customerHash = await bcrypt.hash('Customer@123', env.bcryptSaltRounds);

  const [shashwat, priya, rahul, ananya, vikram, deepika] = await User.insertMany([
    {
      name: 'Shashwat',
      email: 'shashwat@copper.store',
      password_hash: adminHash,
      role: 'admin',
      phone: '+91 98765 00001',
      shipping_address: 'Copper HQ, Indiranagar, Bengaluru 560038',
      saved_addresses: [
        {
          label: 'Office',
          full_name: 'Shashwat',
          phone: '+91 98765 00001',
          line1: 'Copper HQ, 100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          pincode: '560038',
        },
      ],
    },
    {
      name: 'Priya Sharma',
      email: 'priya@example.com',
      password_hash: customerHash,
      role: 'customer',
      phone: '+91 98765 43210',
      shipping_address: '42 MG Road, Koramangala, Bengaluru 560034',
      saved_addresses: [
        {
          label: 'Home',
          full_name: 'Priya Sharma',
          phone: '+91 98765 43210',
          line1: '42 MG Road, Koramangala 4th Block',
          city: 'Bengaluru',
          pincode: '560034',
        },
        {
          label: 'Work',
          full_name: 'Priya Sharma',
          phone: '+91 98765 43210',
          line1: 'Level 8, Prestige Tech Park, Outer Ring Road',
          city: 'Bengaluru',
          pincode: '560103',
        },
      ],
    },
    {
      name: 'Rahul Verma',
      email: 'rahul@example.com',
      password_hash: customerHash,
      role: 'customer',
      phone: '+91 98111 22334',
      shipping_address: '18 Connaught Place, New Delhi 110001',
    },
    {
      name: 'Ananya Singh',
      email: 'ananya@example.com',
      password_hash: customerHash,
      role: 'customer',
      phone: '+91 98200 55667',
      shipping_address: '704 Sea Breeze, Bandra West, Mumbai 400050',
    },
    {
      name: 'Vikram Nair',
      email: 'vikram@example.com',
      password_hash: customerHash,
      role: 'customer',
      phone: '+91 99001 77889',
      shipping_address: '12 Park Street, Kolkata 700016',
    },
    {
      name: 'Deepika Rao',
      email: 'deepika@example.com',
      password_hash: customerHash,
      role: 'customer',
      phone: '+91 97400 33445',
      shipping_address: '9 Jubilee Hills, Hyderabad 500033',
    },
  ]);

  const insertedProducts = await Product.insertMany(
    catalogProducts.map((p) => ({ ...p, is_active: true }))
  );
  const bySku = new Map(insertedProducts.map((p) => [p.sku, p]));

  await Coupon.insertMany([
    {
      code: 'COPPER10',
      description: '10% off up to ₹500 on orders ₹499+',
      discount_type: 'percent',
      discount_value: 10,
      min_order_amount: 499,
      max_discount: 500,
      usage_limit: 500,
      is_active: true,
    },
    {
      code: 'WELCOME200',
      description: 'Flat ₹200 off on orders ₹999+',
      discount_type: 'flat',
      discount_value: 200,
      min_order_amount: 999,
      max_discount: null,
      usage_limit: 200,
      is_active: true,
    },
    {
      code: 'FREESHIP',
      description: 'Flat ₹79 off shipping on orders ₹299+',
      discount_type: 'flat',
      discount_value: 79,
      min_order_amount: 299,
      max_discount: null,
      usage_limit: null,
      is_active: true,
    },
  ]);

  const sampleOrders = [
    {
      order_number: '#1080',
      customer: deepika,
      sku: 'SKU-0014',
      status: 'Delivered',
      payment_method: 'UPI',
      payment_status: 'Paid',
      created_at: new Date('2026-11-24T10:15:00Z'),
    },
    {
      order_number: '#1081',
      customer: vikram,
      sku: 'SKU-0032',
      status: 'Shipped',
      payment_method: 'Card',
      payment_status: 'Paid',
      created_at: new Date('2026-11-25T14:20:00Z'),
    },
    {
      order_number: '#1082',
      customer: ananya,
      sku: 'SKU-0078',
      status: 'Delivered',
      payment_method: 'UPI',
      payment_status: 'Paid',
      created_at: new Date('2026-11-26T16:45:00Z'),
    },
    {
      order_number: '#1083',
      customer: rahul,
      sku: 'SKU-0019',
      status: 'Shipped',
      payment_method: 'COD',
      payment_status: 'Pending',
      created_at: new Date('2026-11-27T11:30:00Z'),
    },
    {
      order_number: '#1084',
      customer: priya,
      sku: 'SKU-0041',
      status: 'Pending',
      payment_method: 'UPI',
      payment_status: 'Paid',
      created_at: new Date('2026-11-29T09:05:00Z'),
    },
  ];

  for (const s of sampleOrders) {
    const prod = bySku.get(s.sku);
    const history = [
      {
        status: 'Pending',
        note: 'Order placed',
        changed_by: s.customer._id,
        changed_by_name: s.customer.name,
        created_at: s.created_at,
      },
    ];
    if (s.status === 'Shipped' || s.status === 'Delivered') {
      history.push({
        status: 'Processing',
        note: 'Order packed at warehouse',
        changed_by: shashwat._id,
        changed_by_name: shashwat.name,
        created_at: s.created_at,
      });
      history.push({
        status: 'Shipped',
        note: 'Dispatched via Express Courier',
        changed_by: shashwat._id,
        changed_by_name: shashwat.name,
        created_at: s.created_at,
      });
    }
    if (s.status === 'Delivered') {
      history.push({
        status: 'Delivered',
        note: 'Delivered to customer',
        changed_by: shashwat._id,
        changed_by_name: shashwat.name,
        created_at: s.created_at,
      });
    }

    await Order.create({
      order_number: s.order_number,
      customer: s.customer._id,
      customer_name: s.customer.name,
      customer_email: s.customer.email,
      items: [
        {
          product: prod._id,
          product_id: String(prod._id),
          product_name: prod.name,
          product_sku: prod.sku,
          product_image_url: prod.image_url,
          unit_price: prod.price,
          quantity: 1,
          line_total: prod.price,
        },
      ],
      subtotal: prod.price,
      discount_amount: 0,
      shipping_fee: 0,
      tax_amount: 0,
      total_amount: prod.price,
      status: s.status,
      payment_method: s.payment_method,
      payment_status: s.payment_status,
      shipping_address: s.customer.shipping_address,
      status_history: history,
      created_at: s.created_at,
    });
  }

  const reviewSeeds = [
    {
      product: bySku.get('SKU-0041')._id,
      user: priya._id,
      user_name: priya.name,
      rating: 5,
      title: 'Super crisp audio & fit',
      comment: 'Battery easily lasts my entire work week and the ANC blocks out metro noise surprisingly well.',
      verified_purchase: true,
    },
    {
      product: bySku.get('SKU-1001')._id,
      user: ananya._id,
      user_name: ananya.name,
      rating: 5,
      title: 'Flagship camera & Titanium build',
      comment: '5x telephoto and battery backup are noticeably better than previous generations.',
      verified_purchase: true,
    },
    {
      product: bySku.get('SKU-3001')._id,
      user: rahul._id,
      user_name: rahul.name,
      rating: 5,
      title: 'Best ANC headphones for flights',
      comment: 'Silence on flights is unreal and multipoint pairing between laptop and phone is instant.',
      verified_purchase: true,
    },
    {
      product: bySku.get('SKU-0091')._id,
      user: vikram._id,
      user_name: vikram.name,
      rating: 5,
      title: 'Thocky switches right out of the box',
      comment: 'The copper tactile switches feel fantastic and tri-mode wireless switches seamlessly between Mac and Windows.',
      verified_purchase: false,
    },
  ];
  await Review.insertMany(reviewSeeds);

  await Wishlist.create({ user: priya._id, product: bySku.get('SKU-0091')._id });

  return true;
}

if (require.main === module) {
  (async () => {
    try {
      await connectDb();
      const force = process.argv.includes('--force');
      const addProducts = process.argv.includes('--add-products');
      if (addProducts) {
        const added = await seedAdditionalProducts();
        console.log(`Added ${added} new catalog products into MongoDB.`);
      } else {
        const seeded = await seedIfEmpty({ force });
        if (!seeded) {
          const added = await seedAdditionalProducts();
          console.log(`Database already initialized; synced ${added} new catalog products.`);
        } else {
          console.log('MongoDB seeded successfully with full 42-product catalog.');
        }
      }
      await closeDb();
      process.exit(0);
    } catch (err) {
      console.error('Seed failed:', err);
      process.exit(1);
    }
  })();
}

module.exports = { seedIfEmpty, seedAdditionalProducts };
