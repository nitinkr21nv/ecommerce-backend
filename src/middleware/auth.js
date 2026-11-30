const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim() || null;
}

async function loadUserFromToken(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new UnauthorizedError('Invalid or expired authentication token');
  }

  const user = await User.findById(decoded.sub);
  if (!user) {
    throw new UnauthorizedError('User associated with this token no longer exists');
  }
  return user;
}

async function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new UnauthorizedError('Missing Bearer token in Authorization header'));
  }
  try {
    req.user = await loadUserFromToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }
  try {
    req.user = await loadUserFromToken(token);
  } catch {
    req.user = null;
  }
  return next();
}

function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(`Access denied. Required role: ${allowedRoles.join(' or ')}`)
      );
    }
    return next();
  };
}

module.exports = {
  authenticate,
  optionalAuth,
  authorize,
};
