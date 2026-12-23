/**
 * Dev-only MongoDB. Starts an in-memory mongod on port 27017 so the app runs
 * locally with no MongoDB installation. Data disappears when you stop it -
 * for anything you want to keep, point MONGODB_URI at Atlas instead.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';

const port = Number(process.env.DEV_MONGO_PORT || 27017);
const mongod = await MongoMemoryServer.create({
  instance: { port, dbName: 'ams_billing' },
});

console.log(`[dev-mongo] listening on ${mongod.getUri()}ams_billing`);
console.log('[dev-mongo] in-memory only - data is lost when this stops.');

const shutdown = async () => {
  await mongod.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
