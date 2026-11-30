const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { computeCartSummary, evaluateCoupon } = require('../services/cartService');
const { BadRequestError, NotFoundError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');

const router = express.Router();
router.use(authenticate);

const addToCartSchema = z
  .object({
    productId: z.string().trim().optional(),
    product_id: z.string().trim().optional(),
    quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(99).optional().default(1),
  })
  .refine((d) => d.productId || d.product_id, {
    message: 'productId (or product_id) is required',
  });

const updateQuantitySchema = z.object({
  quantity: z.coerce.number().int().min(0, 'Quantity cannot be negative').max(99),
});

const applyCouponSchema = z.object({
  code: z.string().trim().min(2, 'Coupon code is required').max(30),
});

// GET /api/cart
router.get('/', async (req, res, next) => {
  try {
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, 'Cart retrieved', { cart });
  } catch (err) {
    return next(err);
  }
});

async function handleAddToCart(req, res, next) {
  try {
    const productId = req.body.productId ?? req.body.product_id;
    const quantity = req.body.quantity ?? 1;

    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findOne({ _id: productId, is_active: true });
    if (!product) {
      throw new NotFoundError('Product not found or unavailable');
    }
    if (product.stock < 1) {
      throw new BadRequestError(`"${product.name}" is currently out of stock`);
    }

    let cartDoc = await Cart.findOne({ user: req.user._id });
    if (!cartDoc) {
      cartDoc = new Cart({ user: req.user._id, items: [] });
    }

    const existingItem = cartDoc.items.find((i) => String(i.product) === String(product._id));
    const desiredQty = (existingItem ? existingItem.quantity : 0) + quantity;
    if (desiredQty > product.stock) {
      throw new BadRequestError(
        `Cannot add ${quantity} unit(s). Only ${product.stock} unit(s) of "${product.name}" available in stock`
      );
    }

    if (existingItem) {
      existingItem.quantity = desiredQty;
    } else {
      cartDoc.items.push({ product: product._id, quantity: desiredQty });
    }

    await cartDoc.save();
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 201, 'Item added to cart', { cart });
  } catch (err) {
    return next(err);
  }
}

router.post('/', validate(addToCartSchema), handleAddToCart);
router.post('/items', validate(addToCartSchema), handleAddToCart);

// POST /api/cart/coupon
router.post('/coupon', validate(applyCouponSchema), async (req, res, next) => {
  try {
    const code = req.body.code.toUpperCase();
    const current = await computeCartSummary(req.user._id);

    if (current.items.length === 0) {
      throw new BadRequestError('Add items to your cart before applying a coupon');
    }

    const evaluation = await evaluateCoupon(code, current.subtotal);
    if (!evaluation.valid) {
      throw new BadRequestError(evaluation.reason || 'Invalid coupon code');
    }

    await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { coupon_code: evaluation.coupon.code } },
      { upsert: true }
    );

    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, `Coupon ${evaluation.coupon.code} applied`, { cart });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cart/coupon
router.delete('/coupon', async (req, res, next) => {
  try {
    await Cart.findOneAndUpdate({ user: req.user._id }, { $set: { coupon_code: null } });
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, 'Coupon removed', { cart });
  } catch (err) {
    return next(err);
  }
});

async function handleUpdateCartQuantity(req, res, next) {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const { quantity } = req.body;
    const cartDoc = await Cart.findOne({ user: req.user._id });
    if (!cartDoc) {
      throw new NotFoundError('Item not found in cart');
    }

    const idx = cartDoc.items.findIndex((i) => String(i.product) === String(productId));
    if (idx === -1) {
      throw new NotFoundError('Item not found in cart');
    }

    if (quantity === 0) {
      cartDoc.items.splice(idx, 1);
    } else {
      const product = await Product.findById(productId);
      if (!product || !product.is_active) {
        throw new BadRequestError('Product is no longer available');
      }
      if (quantity > product.stock) {
        throw new BadRequestError(
          `Only ${product.stock} unit(s) of "${product.name}" available in stock`
        );
      }
      cartDoc.items[idx].quantity = quantity;
    }

    await cartDoc.save();
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(
      res,
      200,
      quantity === 0 ? 'Item removed from cart' : 'Cart quantity updated',
      { cart }
    );
  } catch (err) {
    return next(err);
  }
}

router.patch('/:productId', validate(updateQuantitySchema), handleUpdateCartQuantity);
router.put('/:productId', validate(updateQuantitySchema), handleUpdateCartQuantity);
router.patch('/items/:productId', validate(updateQuantitySchema), handleUpdateCartQuantity);

async function handleRemoveCartItem(req, res, next) {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const cartDoc = await Cart.findOne({ user: req.user._id });
    if (!cartDoc) {
      throw new NotFoundError('Item not found in cart');
    }

    const beforeLen = cartDoc.items.length;
    cartDoc.items = cartDoc.items.filter((i) => String(i.product) !== String(productId));
    if (cartDoc.items.length === beforeLen) {
      throw new NotFoundError('Item not found in cart');
    }

    await cartDoc.save();
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, 'Item removed from cart', { cart });
  } catch (err) {
    return next(err);
  }
}

router.delete('/:productId', handleRemoveCartItem);
router.delete('/items/:productId', handleRemoveCartItem);

// DELETE /api/cart (clear cart)
router.delete('/', async (req, res, next) => {
  try {
    await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { items: [], coupon_code: null } }
    );
    const cart = await computeCartSummary(req.user._id);
    return sendSuccess(res, 200, 'Cart cleared', { cart });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
