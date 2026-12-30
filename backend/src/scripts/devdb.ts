/** Local development database: a single-node replica set persisted under .data/. */
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { rootDir } from '../config/env.js';

if (process.env.MONGODB_URI) {
  console.log('MONGODB_URI is set; not starting a local database.');
} else {
  const dbPath = path.join(rootDir, '.data', 'mongo');
  fs.mkdirSync(dbPath, { recursive: true });
  const replSet = await MongoMemoryReplSet.create({
    replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ port: 27027, dbPath, storageEngine: 'wiredTiger' }],
  });
  console.log(`Development MongoDB ready: ${replSet.getUri()}`);
  setInterval(() => {}, 1 << 30);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => void replSet.stop({ doCleanup: false }).then(() => process.exit(0)));
  }
}
