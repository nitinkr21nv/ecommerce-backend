const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Coupon = require('../models/Coupon');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');

const router = express.Router();

const createCouponSchema = z.object({
  code: z.string().trim().min(3).max(30).transform((s) => s.toUpperCase()),
  description: z.string().trim().max(200).optional().default(''),
  discount_type: z.enum(['percent', 'flat']),
  discount_value: z.coerce.number().positive(),
  min_order_amount: z.coerce.number().min(0).optional().default(0),
  max_discount: z.coerce.number().positive().nullable().optional().default(null),
  usage_limit: z.coerce.number().int().positive().nullable().optional().default(null),
  expires_at: z.string().nullable().optional().default(null),
  is_active: z.boolean().optional().default(true),
});

const toggleCouponSchema = z.object({
  is_active: z.boolean().optional(),
  usage_limit: z.coerce.number().int().positive().nullable().optional(),
  expires_at: z.string().nullable().optional(),
});

// GET /api/coupons/active
router.get('/active', async (_req, res, next) => {
  try {
    const now = new Date();
    const all = await Coupon.find({
      is_active: true,
      $or: [{ expires_at: null }, { expires_at: { $gt: now } }],
    })
      .sort({ min_order_amount: 1 })
      .lean();

    const coupons = all
      .filter((c) => c.usage_limit === null || c.used_count < c.usage_limit)
      .map((c) => ({
        id: String(c._id),
        code: c.code,
        description: c.description,
        discount_type: c.discount_type,
        discount_value: c.discount_value,
        min_order_amount: c.min_order_amount,
        max_discount: c.max_discount,
        expires_at: c.expires_at,
      }));

    return sendSuccess(res, 200, 'Active coupons fetched', { coupons });
  } catch (err) {
    return next(err);
  }
});

// Admin endpoints
router.get('/', authenticate, authorize('admin'), async (_req, res, next) => {
  try {
    const coupons = await Coupon.find({}).sort({ created_at: -1 });
    return sendSuccess(res, 200, 'All coupons fetched', { coupons });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('admin'), validate(createCouponSchema), async (req, res, next) => {
  try {
    const d = req.body;
    if (d.discount_type === 'percent' && d.discount_value > 100) {
      throw new BadRequestError('Percentage discount cannot exceed 100%');
    }

    const exists = await Coupon.findOne({ code: d.code });
    if (exists) {
      throw new ConflictError(`Coupon code "${d.code}" already exists`);
    }

    const coupon = await Coupon.create({
      ...d,
      expires_at: d.expires_at ? new Date(d.expires_at) : null,
    });
    return sendSuccess(res, 201, 'Coupon created', { coupon });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id', authenticate, authorize('admin'), validate(toggleCouponSchema), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new BadRequestError('Invalid coupon ID');
    }
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) {
      throw new NotFoundError('Coupon not found');
    }

    if (req.body.is_active !== undefined) coupon.is_active = req.body.is_active;
    if (req.body.usage_limit !== undefined) coupon.usage_limit = req.body.usage_limit;
    if (req.body.expires_at !== undefined) {
      coupon.expires_at = req.body.expires_at ? new Date(req.body.expires_at) : null;
    }
    await coupon.save();

    return sendSuccess(res, 200, 'Coupon updated', { coupon });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
