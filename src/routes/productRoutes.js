const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Product = require('../models/Product');
const Review = require('../models/Review');
const InventoryLog = require('../models/InventoryLog');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');
const { sendSuccess, roundMoney } = require('../utils/response');

const router = express.Router();

const createProductSchema = z.object({
  sku: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(2, 'Product name must be at least 2 characters').max(140),
  brand: z.string().trim().max(60).optional().default('Copper'),
  description: z.string().trim().min(5, 'Description must be at least 5 characters').max(2000),
  price: z.coerce.number().min(0, 'Price must be 0 or greater'),
  mrp: z.coerce.number().min(0).optional(),
  category: z.string().trim().min(2, 'Category is required').max(60),
  stock: z.coerce.number().int().min(0, 'Stock cannot be negative'),
  low_stock_threshold: z.coerce.number().int().min(0).max(1000).optional().default(10),
  image_url: z
    .string()
    .trim()
    .refine(
      (val) => val === '' || val.startsWith('http://') || val.startsWith('https://') || val.startsWith('/'),
      'image_url must be a valid http(s) URL or relative path'
    )
    .optional()
    .default(''),
  highlights: z.array(z.string().trim()).optional().default([]),
  is_active: z.boolean().optional().default(true),
});

const updateProductSchema = createProductSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  'Provide at least one field to update'
);

const listQuerySchema = z.object({
  search: z.string().trim().optional(),
  q: z.string().trim().optional(),
  category: z.string().trim().optional(),
  brand: z.string().trim().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  min_price: z.coerce.number().min(0).optional(),
  max_price: z.coerce.number().min(0).optional(),
  inStock: z.enum(['true', 'false', '1', '0']).optional(),
  in_stock: z.enum(['true', 'false', '1', '0']).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'rating', 'name_asc', 'stock_asc'])
    .optional()
    .default('newest'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(24),
});

function formatProduct(doc) {
  if (!doc) return null;
  const p = doc.toObject ? doc.toObject() : doc;
  const stockStatus =
    p.stock === 0
      ? 'Out of Stock'
      : p.stock <= Math.ceil((p.low_stock_threshold || 10) / 2)
        ? 'Low'
        : p.stock <= (p.low_stock_threshold || 10)
          ? 'Medium'
          : 'In Stock';

  return {
    id: String(p._id),
    sku: p.sku,
    name: p.name,
    brand: p.brand || 'Copper',
    description: p.description,
    price: roundMoney(p.price),
    mrp: p.mrp ? roundMoney(p.mrp) : roundMoney(p.price),
    category: p.category,
    stock: p.stock,
    low_stock_threshold: p.low_stock_threshold ?? 10,
    stock_status: stockStatus,
    image_url: p.image_url,
    highlights: p.highlights || [],
    rating_avg: p.rating_avg || 0,
    review_count: p.review_count || 0,
    is_active: Boolean(p.is_active),
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

async function generateSku() {
  const random = Math.floor(1000 + Math.random() * 9000);
  const candidate = `SKU-${random}`;
  const exists = await Product.exists({ sku: candidate });
  return exists ? `SKU-${Date.now().toString().slice(-6)}` : candidate;
}

// GET /api/products/categories
router.get('/categories', async (_req, res, next) => {
  try {
    const categories = await Product.aggregate([
      { $match: { is_active: true } },
      { $group: { _id: '$category', product_count: { $sum: 1 }, total_stock: { $sum: '$stock' } } },
      { $project: { _id: 0, category: '$_id', product_count: 1, total_stock: 1 } },
      { $sort: { category: 1 } },
    ]);
    return sendSuccess(res, 200, 'Categories fetched', { categories });
  } catch (err) {
    return next(err);
  }
});

// GET /api/products
router.get('/', optionalAuth, validate(listQuerySchema, 'query'), async (req, res, next) => {
  try {
    const q = req.query;
    const searchTerm = q.search || q.q || '';
    const minPrice = q.minPrice ?? q.min_price;
    const maxPrice = q.maxPrice ?? q.max_price;
    const inStockParam = q.inStock ?? q.in_stock;
    const isAdmin = req.user?.role === 'admin';

    const filter = {};
    if (!(isAdmin && q.includeInactive === 'true')) {
      filter.is_active = true;
    }

    if (searchTerm) {
      const regex = new RegExp(searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: regex }, { description: regex }, { category: regex }, { sku: regex }, { brand: regex }];
    }

    if (q.category && q.category.toLowerCase() !== 'all') {
      filter.category = new RegExp(`^${q.category.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }

    if (q.brand && q.brand.toLowerCase() !== 'all') {
      filter.brand = new RegExp(`^${q.brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }

    if (q.minRating !== undefined) {
      filter.rating_avg = { $gte: q.minRating };
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined) filter.price.$gte = minPrice;
      if (maxPrice !== undefined) filter.price.$lte = maxPrice;
    }

    if (inStockParam === 'true' || inStockParam === '1') {
      filter.stock = { $gt: 0 };
    }

    const sortMap = {
      newest: { created_at: -1, _id: -1 },
      price_asc: { price: 1, _id: -1 },
      price_desc: { price: -1, _id: -1 },
      rating: { rating_avg: -1, review_count: -1 },
      name_asc: { name: 1 },
      stock_asc: { stock: 1 },
    };

    const skip = (q.page - 1) * q.limit;
    const [total, rows, categories, brands, boundsAgg] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter).sort(sortMap[q.sort] || sortMap.newest).skip(skip).limit(q.limit).lean(),
      Product.distinct('category', { is_active: true }),
      Product.distinct('brand', { is_active: true }),
      Product.aggregate([
        { $match: { is_active: true } },
        { $group: { _id: null, min_price: { $min: '$price' }, max_price: { $max: '$price' } } },
      ]),
    ]);

    const bounds = boundsAgg[0] || { min_price: 0, max_price: 0 };

    return sendSuccess(
      res,
      200,
      'Products fetched',
      { products: rows.map(formatProduct) },
      {
        pagination: {
          total,
          page: q.page,
          limit: q.limit,
          total_pages: Math.ceil(total / q.limit) || 1,
        },
        filters: {
          categories: categories.sort(),
          brands: brands.filter(Boolean).sort(),
          price_bounds: {
            min: roundMoney(bounds.min_price),
            max: roundMoney(bounds.max_price),
          },
        },
      }
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findById(req.params.id).lean();
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const reviews = await Review.find({ product: product._id }).sort({ created_at: -1 }).lean();

    return sendSuccess(res, 200, 'Product details fetched', {
      product: formatProduct(product),
      reviews: reviews.map((r) => ({
        id: String(r._id),
        product_id: String(r.product),
        user_id: String(r.user),
        user_name: r.user_name,
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        verified_purchase: Boolean(r.verified_purchase),
        created_at: r.created_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/products (Admin)
router.post('/', authenticate, authorize('admin'), validate(createProductSchema), async (req, res, next) => {
  try {
    const data = req.body;
    const sku = data.sku || (await generateSku());

    const existingSku = await Product.findOne({ sku });
    if (existingSku) {
      throw new ConflictError(`A product with SKU "${sku}" already exists`);
    }

    const product = await Product.create({
      ...data,
      sku,
      price: roundMoney(data.price),
      mrp: data.mrp !== undefined ? roundMoney(data.mrp) : roundMoney(data.price),
    });

    if (data.stock > 0) {
      await InventoryLog.create({
        product: product._id,
        product_name: product.name,
        change_amount: data.stock,
        stock_before: 0,
        stock_after: data.stock,
        reason: 'Initial stock on product creation',
        actor: req.user._id,
        actor_name: req.user.name,
      });
    }

    return sendSuccess(res, 201, 'Product created successfully', {
      product: formatProduct(product),
    });
  } catch (err) {
    return next(err);
  }
});

async function handleUpdateProduct(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid product ID');
    }

    const existing = await Product.findById(req.params.id);
    if (!existing) {
      throw new NotFoundError('Product not found');
    }

    const data = req.body;
    if (data.sku && data.sku !== existing.sku) {
      const conflict = await Product.findOne({ sku: data.sku, _id: { $ne: existing._id } });
      if (conflict) {
        throw new ConflictError(`SKU "${data.sku}" is already used by another product`);
      }
    }

    const stockBefore = existing.stock;
    Object.assign(existing, data);
    if (data.price !== undefined) existing.price = roundMoney(data.price);
    if (data.mrp !== undefined) existing.mrp = roundMoney(data.mrp);

    await existing.save();

    if (data.stock !== undefined && data.stock !== stockBefore) {
      await InventoryLog.create({
        product: existing._id,
        product_name: existing.name,
        change_amount: existing.stock - stockBefore,
        stock_before: stockBefore,
        stock_after: existing.stock,
        reason: 'Admin product stock adjustment',
        actor: req.user._id,
        actor_name: req.user.name,
      });
    }

    return sendSuccess(res, 200, 'Product updated successfully', {
      product: formatProduct(existing),
    });
  } catch (err) {
    return next(err);
  }
}

router.put('/:id', authenticate, authorize('admin'), validate(updateProductSchema), handleUpdateProduct);
router.patch('/:id', authenticate, authorize('admin'), validate(updateProductSchema), handleUpdateProduct);

// DELETE /api/products/:id (Admin)
router.delete('/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid product ID');
    }

    const deleted = await Product.findByIdAndDelete(req.params.id);
    if (!deleted) {
      throw new NotFoundError('Product not found');
    }

    return sendSuccess(res, 200, 'Product deleted successfully', {
      deleted_product_id: String(deleted._id),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
