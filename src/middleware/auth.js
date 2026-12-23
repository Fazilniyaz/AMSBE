import { env } from '../config/env.js';
import { verifyToken } from '../utils/token.js';

function authError(message, { status = 401, code = 'UNAUTHORIZED' } = {}) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  err.code = code;
  return err;
}

/** Refuses the request unless it carries a live token in the Authorization header. */
export function requireAuth(req, res, next) {
  if (!env.auth.passcode || !env.auth.secret) {
    return next(
      authError(
        'The login gate is not configured. Set AUTH_PASSCODE and AUTH_SESSION_SECRET in the backend environment.',
        { status: 503, code: 'AUTH_NOT_CONFIGURED' }
      )
    );
  }

  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return next(authError('Sign in to continue.'));

  const payload = verifyToken(token, env.auth.secret);
  if (!payload) return next(authError('Your session has ended. Enter the passcode again.'));

  req.auth = payload;
  next();
}

/**
 * A six-digit passcode is only a million guesses, so the login route needs a
 * cost per attempt. Kept in memory on purpose: there is one shop and one
 * passcode, and a Redis dependency would be more moving parts than the
 * problem deserves.
 *
 * On Vercel each warm instance keeps its own counter, so a determined attacker
 * could get more attempts than the limit suggests by spreading them across
 * cold starts. That is why the passcode length floor below matters, and why
 * the lockout grows rather than resets.
 */
const attempts = new Map();
const WINDOW_MS = 15 * 60_000;
const FREE_ATTEMPTS = 5;
const MAX_TRACKED = 5_000;

function clientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function sweep(now) {
  if (attempts.size < MAX_TRACKED) return;
  for (const [key, rec] of attempts) {
    if (rec.blockedUntil < now && rec.last + WINDOW_MS < now) attempts.delete(key);
  }
}

/** Milliseconds the caller must still wait, or 0 when they may try now. */
export function loginBlockedFor(req) {
  const rec = attempts.get(clientKey(req));
  if (!rec) return 0;
  const remaining = rec.blockedUntil - Date.now();
  return remaining > 0 ? remaining : 0;
}

export function recordLoginFailure(req) {
  const now = Date.now();
  sweep(now);

  const key = clientKey(req);
  const rec = attempts.get(key) ?? { count: 0, blockedUntil: 0, last: now };

  // A quiet quarter of an hour forgives the earlier misses.
  if (rec.last + WINDOW_MS < now && rec.blockedUntil < now) rec.count = 0;

  rec.count += 1;
  rec.last = now;

  if (rec.count > FREE_ATTEMPTS) {
    // 5s, 10s, 20s, 40s ... capped at five minutes.
    const over = rec.count - FREE_ATTEMPTS;
    const delay = Math.min(5_000 * 2 ** (over - 1), 300_000);
    rec.blockedUntil = now + delay;
  }

  attempts.set(key, rec);
  return rec;
}

export function clearLoginFailures(req) {
  attempts.delete(clientKey(req));
}
