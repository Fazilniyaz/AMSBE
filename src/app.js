import express from 'express';
import cors from 'cors';
import { env, whatsAppConfigErrors } from './config/env.js';
import { connectDb } from './db/connect.js';
import { billsRouter, previewRouter } from './routes/bills.js';
import { authRouter } from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';
import { asyncHandler, notFoundHandler, errorHandler } from './middleware/errors.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const allowAnyOrigin = env.corsOrigins.includes('*');
  app.use(
    cors({
      origin: allowAnyOrigin ? true : env.corsOrigins,
      methods: ['GET', 'POST', 'OPTIONS'],
      // The session token rides in Authorization, so the browser needs it
      // named here before it will send it cross-origin.
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 86_400,
    })
  );

  // --- open routes: no database, no session ---

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'amsbilling-be', time: new Date().toISOString() });
  });

  // Only what the login screen needs to name the shop. Everything that could
  // tell an unauthenticated caller about our configuration lives in
  // /api/config, behind the gate.
  app.get('/api/shop', (req, res) => {
    res.json({
      shop: {
        name: env.shop.name,
        tagline: env.shop.tagline,
        monogram: env.shop.monogram,
      },
      authConfigured: Boolean(env.auth.passcode && env.auth.secret),
    });
  });

  app.use('/api/auth', authRouter);

  // --- everything below needs a session ---

  app.get('/api/config', requireAuth, (req, res) => {
    const missing = whatsAppConfigErrors();
    res.json({
      shop: env.shop,
      billStartNo: env.billStartNo,
      whatsapp: {
        configured: missing.length === 0,
        missing,
        mode: env.whatsapp.useTemplate ? 'template' : 'session',
        templateName: env.whatsapp.useTemplate ? env.whatsapp.templateName : null,
        defaultCountryCode: env.whatsapp.defaultCountryCode,
      },
    });
  });

  // Draft rendering needs no database, but it does render shop data, so it
  // stays behind the gate with everything else.
  app.use('/api/bills', requireAuth, previewRouter);

  // --- everything below also needs the database ---

  app.use(
    '/api/bills',
    requireAuth,
    asyncHandler(async (req, res, next) => {
      try {
        await connectDb();
      } catch (cause) {
        // A dead database is an operational problem, not a mystery 500 - say so.
        console.error('[db] connection failed:', cause.message);
        const err = new Error(
          'Cannot reach the database. Check MONGODB_URI, and that MongoDB is running.'
        );
        err.status = 503;
        err.expose = true;
        err.code = 'DB_UNAVAILABLE';
        throw err;
      }
      next();
    }),
    billsRouter
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
