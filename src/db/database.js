const mongoose = require('mongoose');
const env = require('../config/env');

let isConnected = false;

async function connectDb(uri = env.mongoUri) {
  if (mongoose.connection.readyState === 1) {
    isConnected = true;
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });
  isConnected = true;
  return mongoose.connection;
}

async function closeDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  isConnected = false;
}

function getConnectionStatus() {
  return isConnected && mongoose.connection.readyState === 1;
}

module.exports = {
  connectDb,
  closeDb,
  getConnectionStatus,
};
