const env = require('./config/env');
const { connectDb, closeDb } = require('./db/database');
const { seedIfEmpty } = require('./db/seed');
const { createApp } = require('./app');

async function startServer() {
  await connectDb(env.mongoUri);
  console.log(`Connected to MongoDB: ${env.mongoUri}`);

  const seeded = await seedIfEmpty();
  if (seeded) {
    console.log('Seeded initial Copper catalog, users, coupons, and orders in MongoDB.');
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`\nCopper E-Commerce Store & Admin running at http://localhost:${env.port}`);
    console.log(`API Health: http://localhost:${env.port}/api/health\n`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start Copper server:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
