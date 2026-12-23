import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { issueToken, secretsMatch } from '../utils/token.js';
import { asyncHandler } from '../middleware/errors.js';
import {
  clearLoginFailures,
  loginBlockedFor,
  recordLoginFailure,
  requireAuth,
} from '../middleware/auth.js';

export const authRouter = Router();

const loginInput = z.object({
  passcode: z.string().min(1, 'Enter the passcode').max(128),
});

function fail(message, { status = 401, code = 'BAD_PASSCODE', meta } = {}) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  err.code = code;
  if (meta) err.meta = meta;
  return err;
}

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    if (!env.auth.passcode || !env.auth.secret) {
      throw fail(
        'The login gate is not configured yet. Set AUTH_PASSCODE and AUTH_SESSION_SECRET in the backend environment.',
        { status: 503, code: 'AUTH_NOT_CONFIGURED' }
      );
    }

    const waitMs = loginBlockedFor(req);
    if (waitMs > 0) {
      const seconds = Math.ceil(waitMs / 1000);
      throw fail(`Too many wrong tries. Wait ${seconds}s and try again.`, {
        status: 429,
        code: 'TOO_MANY_ATTEMPTS',
        meta: { retryAfterSeconds: seconds },
      });
    }

    const parsed = loginInput.safeParse(req.body ?? {});
    if (!parsed.success) throw fail('Enter the passcode.', { status: 400, code: 'VALIDATION' });

    if (!secretsMatch(parsed.data.passcode, env.auth.passcode)) {
      const rec = recordLoginFailure(req);
      const left = Math.max(0, 5 - rec.count);
      throw fail(
        left > 0 && left <= 2
          ? `Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left before a pause.`
          : 'Wrong passcode.'
      );
    }

    clearLoginFailures(req);
    const { token, expiresAt } = issueToken({
      secret: env.auth.secret,
      hours: env.auth.sessionHours,
    });
    res.json({ token, expiresAt });
  })
);

// Lets the app find out on load whether the stored token is still good.
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, subject: req.auth.sub, expiresAt: new Date(req.auth.exp).toISOString() });
});
