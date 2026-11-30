require('dotenv').config({ quiet: true });

const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/copper_ecommerce',
  jwtSecret: process.env.JWT_SECRET || 'copper-dev-fallback-secret-key',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS) || 10,
  freeShippingThreshold: Number(process.env.FREE_SHIPPING_THRESHOLD ?? 999),
  flatShippingFee: Number(process.env.FLAT_SHIPPING_FEE ?? 79),
  taxRate: Number(process.env.TAX_RATE ?? 0),
};

module.exports = env;
