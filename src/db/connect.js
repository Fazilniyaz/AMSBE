import mongoose from 'mongoose';
import { env } from '../config/env.js';

mongoose.set('strictQuery', true);

/**
 * On Vercel every request may hit a cold lambda. Without this cache each one
 * opens a fresh pool and Atlas starts refusing connections, so the promise is
 * parked on `globalThis` and reused for the life of the container.
 */
const cache = (globalThis.__amsMongoose ??= { conn: null, promise: null });

export async function connectDb() {
  if (cache.conn && mongoose.connection.readyState === 1) return cache.conn;

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(env.mongoUri, {
        serverSelectionTimeoutMS: 10_000,
        // Serverless containers handle one request at a time - a big pool is waste.
        maxPoolSize: env.isServerless ? 5 : 10,
        // Fail fast instead of silently queueing queries while disconnected.
        bufferCommands: false,
      })
      .then((m) => m.connection)
      .catch((err) => {
        cache.promise = null; // let the next request retry
        throw err;
      });
  }

  cache.conn = await cache.promise;
  return cache.conn;
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  cache.conn = null;
  cache.promise = null;
}
