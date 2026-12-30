import mongoose from 'mongoose';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { syncIndexes } from './models/index.js';
import { ensurePlatformDefaults } from './services/platform.js';

async function connect() {
  // In development the database process may still be starting.
  for (let attempt = 1; ; attempt++) {
    try {
      await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 3000 });
      return;
    } catch (error) {
      if (attempt >= (env.isProd ? 5 : 200)) throw error;
      if (attempt % 5 === 1) console.log('Waiting for MongoDB…');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

await connect();
await syncIndexes();
await ensurePlatformDefaults();
const server = createApp().listen(env.port, () => console.log(`LoyalBrew API on http://localhost:${env.port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => void mongoose.disconnect().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
