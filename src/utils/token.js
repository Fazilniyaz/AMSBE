import crypto from 'node:crypto';

/**
 * A small signed-token scheme instead of a JWT library.
 *
 * The two deployments sit on different origins (two Vercel projects), and
 * third-party cookies are blocked by default in Safari and on the way out in
 * Chrome, so a cookie session would quietly stop working for some phones.
 * The token therefore travels in the Authorization header, which needs no
 * cookie policy and no CORS credentials dance.
 */

const VERSION = 'v1';

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function sign(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function issueToken({ secret, hours, subject = 'owner' }) {
  const now = Date.now();
  const payload = {
    sub: subject,
    iat: now,
    exp: now + hours * 3600_000,
  };
  const payloadB64 = b64url(JSON.stringify(payload));
  return {
    token: `${VERSION}.${payloadB64}.${sign(payloadB64, secret)}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

/** Returns the payload, or null for anything that is not a valid live token. */
export function verifyToken(token, secret) {
  if (typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [version, payloadB64, signature] = parts;
  if (version !== VERSION) return null;

  // Compare signatures in constant time. Both sides are base64url of a
  // sha256 HMAC, so they are always the same length and timingSafeEqual
  // will not throw on a length mismatch.
  const expected = sign(payloadB64, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (typeof payload?.exp !== 'number' || payload.exp <= Date.now()) return null;
  return payload;
}

/**
 * Compares two secrets without leaking their length or contents through
 * timing. Hashing first makes both sides a fixed 32 bytes.
 */
export function secretsMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
