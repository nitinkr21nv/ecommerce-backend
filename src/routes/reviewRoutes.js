const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Review = require('../models/Review');
const Product = require('../models/Product');
const Order = require('../models/Order');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { BadRequestError, ForbiddenError, NotFoundError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');

const router = express.Router({ mergeParams: true });

const createReviewSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Rating must be between 1 and 5').max(5),
  title: z.string().trim().max(120).optional().default(''),
  comment: z.string().trim().min(3, 'Review comment must be at least 3 characters').max(1500),
});

async function syncProductReviewStats(productId) {
  const reviews = await Review.find({ product: productId });
  const review_count = reviews.length;
  const rating_avg =
    review_count === 0
      ? 0
      : Number((reviews.reduce((sum, r) => sum + r.rating, 0) / review_count).toFixed(2));
  await Product.findByIdAndUpdate(productId, { rating_avg, review_count });
  return { rating_avg, review_count };
}

// GET /api/products/:productId/reviews
router.get('/', async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findById(productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const reviews = await Review.find({ product: product._id }).sort({ created_at: -1 });
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of reviews) {
      distribution[r.rating] = (distribution[r.rating] || 0) + 1;
    }

    return sendSuccess(res, 200, 'Product reviews fetched', {
      rating_avg: product.rating_avg,
      review_count: product.review_count,
      distribution,
      reviews,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/products/:productId/reviews
router.post('/', authenticate, validate(createReviewSchema), async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      throw new BadRequestError('Invalid product ID');
    }

    const product = await Product.findById(productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const { rating, title, comment } = req.body;
    const purchased = await Order.exists({
      customer: req.user._id,
      status: { $ne: 'Cancelled' },
      'items.product': product._id,
    });

    const review = await Review.findOneAndUpdate(
      { product: product._id, user: req.user._id },
      {
        $set: {
          user_name: req.user.name,
          rating,
          title,
          comment,
          verified_purchase: Boolean(purchased),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const stats = await syncProductReviewStats(product._id);

    return sendSuccess(res, 201, 'Review saved successfully', {
      review,
      rating_avg: stats.rating_avg,
      review_count: stats.review_count,
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/products/:productId/reviews/:reviewId
router.delete('/:reviewId', authenticate, async (req, res, next) => {
  try {
    const { productId, reviewId } = req.params;
    if (!mongoose.isValidObjectId(productId) || !mongoose.isValidObjectId(reviewId)) {
      throw new BadRequestError('Invalid ID');
    }

    const review = await Review.findOne({ _id: reviewId, product: productId });
    if (!review) {
      throw new NotFoundError('Review not found');
    }
    if (String(review.user) !== String(req.user._id) && req.user.role !== 'admin') {
      throw new ForbiddenError('You can only delete your own review');
    }

    await review.deleteOne();
    await syncProductReviewStats(productId);

    return sendSuccess(res, 200, 'Review deleted successfully');
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
