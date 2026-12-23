/**
 * Vercel serverless entry point.
 *
 * On Vercel nothing may call app.listen() - the platform invokes the exported
 * handler per request. An Express app is already a (req, res) function, so it
 * can be exported directly. Local development uses src/server.js instead.
 */
import { createApp } from '../src/app.js';

const app = createApp();

export default app;
