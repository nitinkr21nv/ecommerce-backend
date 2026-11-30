const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const env = require('../config/env');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} = require('../utils/errors');
const { sendSuccess } = require('../utils/response');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  phone: z.string().trim().max(30).optional().default(''),
  shipping_address: z.string().trim().max(300).optional().default(''),
  role: z.enum(['customer', 'admin']).optional(),
  admin_invite_code: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please provide a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().max(30).optional(),
  shipping_address: z.string().trim().max(300).optional(),
});

const addAddressSchema = z.object({
  label: z.string().trim().min(1).max(30).optional().default('Home'),
  full_name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(30),
  line1: z.string().trim().min(5).max(250),
  city: z.string().trim().min(2).max(80),
  pincode: z.string().trim().min(4).max(15),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Current password is required'),
  new_password: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

function signToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    shipping_address: user.shipping_address || '',
    saved_addresses: (user.saved_addresses || []).map((a) => ({
      id: String(a._id),
      label: a.label,
      full_name: a.full_name,
      phone: a.phone,
      line1: a.line1,
      city: a.city,
      pincode: a.pincode,
    })),
    created_at: user.created_at,
  };
}

// POST /api/auth/register
router.post('/register', validate(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password, phone, shipping_address, role, admin_invite_code } = req.body;

    let assignedRole = 'customer';
    if (role === 'admin') {
      const configuredInvite = process.env.ADMIN_INVITE_CODE;
      if (!configuredInvite || admin_invite_code !== configuredInvite) {
        throw new ForbiddenError('Cannot self-assign admin role without a valid admin invite code');
      }
      assignedRole = 'admin';
    }

    const existing = await User.findOne({ email });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const password_hash = await bcrypt.hash(password, env.bcryptSaltRounds);
    const saved_addresses = shipping_address
      ? [
          {
            label: 'Home',
            full_name: name,
            phone: phone || '',
            line1: shipping_address,
            city: '',
            pincode: '',
          },
        ]
      : [];

    const user = await User.create({
      name,
      email,
      password_hash,
      role: assignedRole,
      phone,
      shipping_address,
      saved_addresses,
    });

    const token = signToken(user);
    return sendSuccess(res, 201, 'Registration successful', {
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login
router.post('/login', validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const token = signToken(user);
    return sendSuccess(res, 200, 'Login successful', {
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  return sendSuccess(res, 200, 'Profile fetched', {
    user: sanitizeUser(req.user),
  });
});

// PATCH /api/auth/me
router.patch('/me', authenticate, validate(updateProfileSchema), async (req, res, next) => {
  try {
    const { name, phone, shipping_address } = req.body;
    if (name === undefined && phone === undefined && shipping_address === undefined) {
      throw new BadRequestError('Provide at least one field to update');
    }

    if (name !== undefined) req.user.name = name;
    if (phone !== undefined) req.user.phone = phone;
    if (shipping_address !== undefined) req.user.shipping_address = shipping_address;
    await req.user.save();

    return sendSuccess(res, 200, 'Profile updated', { user: sanitizeUser(req.user) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/addresses
router.post('/addresses', authenticate, validate(addAddressSchema), async (req, res, next) => {
  try {
    req.user.saved_addresses.push(req.body);
    const formatted = `${req.body.full_name}, ${req.body.line1}, ${req.body.city} - ${req.body.pincode} (${req.body.phone})`;
    if (!req.user.shipping_address) {
      req.user.shipping_address = formatted;
    }
    await req.user.save();
    return sendSuccess(res, 201, 'Delivery address saved', { user: sanitizeUser(req.user) });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/auth/addresses/:addressId
router.delete('/addresses/:addressId', authenticate, async (req, res, next) => {
  try {
    const addr = req.user.saved_addresses.id(req.params.addressId);
    if (!addr) {
      throw new NotFoundError('Address not found');
    }
    addr.deleteOne();
    await req.user.save();
    return sendSuccess(res, 200, 'Address deleted', { user: sanitizeUser(req.user) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/change-password
router.post('/change-password', authenticate, validate(changePasswordSchema), async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body;
    const valid = await bcrypt.compare(current_password, req.user.password_hash);
    if (!valid) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    req.user.password_hash = await bcrypt.hash(new_password, env.bcryptSaltRounds);
    await req.user.save();

    return sendSuccess(res, 200, 'Password updated successfully');
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
