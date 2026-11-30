const express = require('express');
const mongoose = require('mongoose');
const Wishlist = require('../models/Wishlist');
const Product = require('../models/Product');
const Cart = require('../models/Cart');
const { authenticate } = require('../middleware/auth');
const { computeCartSummary } = require('../services/cartService');
const { BadRequestError, NotFoundError } = require('../utils/errors');
const { sendSuccess, roundMoney } = require('../utils/response');

const router = express.Router();
router.use(authenticate);

// GET /api/wishlist
router.get('/', async (req, res, next) => {
  try {
    const entries = await Wishlist.find({ user: req.user._id })
      .populate('product')
      .sort({ created_at: -1 })
      .lean();

    const items = entries
      .filter((e) => e.product && e.product.is_active)
      .map((e) => ({
        wishlist_id: String(e._id),
        added_at: e.created_at,
        product_id: String(e.product._id),
        sku: e.product.sku,
        name: e.product.name,
        description: e.product.description,
        price: roundMoney(e.product.price),
        mrp: e.product.mrp ? roundMoney(e.product.mrp) : roundMoney(e.product.price),
        category: e.product.category,
        stock: e.product.stock,
        image_url: e.product.image_url,
        rating_avg: e.product.rating_avg || 0,
        review_count: e.product.review_count || 0,
      }));

    return sendSuccess(res, 200, 'Wishlist retrieved', { items });
  } catch (err) {
    return next(err);
  }
});

// POST /api/wishlist/:productId
router.post('/:productId', async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findOne({ _id: productId, is_active: true });
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const existing = await Wishlist.findOne({ user: req.user._id, product: product._id });
    let saved;
    if (existing) {
      await existing.deleteOne();
      saved = false;
    } else {
      await Wishlist.create({ user: req.user._id, product: product._id });
      saved = true;
    }

    return sendSuccess(
      res,
      saved ? 201 : 200,
      saved ? 'Added to wishlist' : 'Removed from wishlist',
      { saved, product_id: String(product._id) }
    );
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/wishlist/:productId
router.delete('/:productId', async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    await Wishlist.deleteOne({ user: req.user._id, product: productId });
    return sendSuccess(res, 200, 'Removed from wishlist', { product_id: productId });
  } catch (err) {
    return next(err);
  }
});

// POST /api/wishlist/:productId/move-to-cart
router.post('/:productId/move-to-cart', async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findOne({ _id: productId, is_active: true });
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    if (product.stock < 1) {
      throw new BadRequestError(`"${product.name}" is currently out of stock`);
    }

    let cartDoc = await Cart.findOne({ user: req.user._id });
    if (!cartDoc) {
      cartDoc = new Cart({ user: req.user._id, items: [] });
    }

    const existingCart = cartDoc.items.find((i) => String(i.product) === String(product._id));
    const newQty = (existingCart ? existingCart.quantity : 0) + 1;
    if (newQty > product.stock) {
      throw new BadRequestError(`Only ${product.stock} unit(s) available in stock`);
    }

    if (existingCart) {
      existingCart.quantity = newQty;
    } else {
      cartDoc.items.push({ product: product._id, quantity: 1 });
    }
    await cartDoc.save();

    await Wishlist.deleteOne({ user: req.user._id, product: product._id });
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, 'Moved item from wishlist to cart', { cart });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
