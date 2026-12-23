import { createApp } from './app.js';
import { connectDb } from './db/connect.js';
import { env, authConfigWarnings } from './config/env.js';

for (const warning of authConfigWarnings()) console.warn('[auth]', warning);

const app = createApp();

// Connect up front locally so a bad MONGODB_URI is obvious immediately, but
// still start listening so /api/health can report the problem.
try {
  await connectDb();
} catch (err) {
  console.error('[startup] could not reach MongoDB:', err.message);
}

app.listen(env.port, () => {
  console.log(`[server] AMS Billing API on http://localhost:${env.port}`);
  console.log(`[server] health: http://localhost:${env.port}/api/health`);
});
