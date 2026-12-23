/**
 * Lists the phone numbers on the business account, and registers one for the
 * Cloud API.
 *
 * Registering is the step the dashboard cannot do. Adding a number in WhatsApp
 * Manager only proves you own it - until it is registered through this call it
 * will not send anything, and nothing in the UI says so.
 *
 *   npm run number:list
 *   npm run number:register -- <phone-number-id> <6-digit-pin>
 */
import 'dotenv/config';
import { env } from '../src/config/env.js';

const API = `https://graph.facebook.com/${env.whatsapp.apiVersion}`;
const { accessToken, businessAccountId } = env.whatsapp;
const [, , action, numberId, pin] = process.argv;

function die(message, hint) {
  console.error(`\n  ${message}`);
  if (hint) console.error(`  ${hint}`);
  console.error('');
  process.exit(1);
}

async function graph(path, options = {}) {
  const res = await fetch(`${API}/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

if (!accessToken) die('WHATSAPP_ACCESS_TOKEN is not set.');
if (!businessAccountId) die('WHATSAPP_BUSINESS_ACCOUNT_ID is not set.');

// --- list ------------------------------------------------------------------

const listed = await graph(
  `${businessAccountId}/phone_numbers?fields=id,display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,throughput`
);

if (!listed.ok) {
  const e = listed.body.error || {};
  if (e.code === 190) die('The access token has expired or is invalid.', 'See WHATSAPP-SETUP.md step 4.');
  die(`Could not read the phone numbers (HTTP ${listed.status}).`, e.message);
}

const numbers = listed.body.data || [];
console.log(`\n  Numbers on this business account (${numbers.length}):\n`);

for (const n of numbers) {
  const verified = n.code_verification_status === 'VERIFIED';
  console.log(`    ${n.display_phone_number}  ${n.verified_name || '(no display name)'}`);
  console.log(`      Phone Number ID: ${n.id}`);
  console.log(`      Ownership:       ${n.code_verification_status || 'UNKNOWN'}${verified ? '' : '  <- verify this first'}`);
  console.log(`      Quality:         ${n.quality_rating || 'n/a'}`);
  if (n.id === env.whatsapp.phoneNumberId) console.log('      ** this is the one the app sends from **');
  console.log('');
}

if (action !== 'register') {
  console.log(`  To register one for sending:\n    npm run number:register -- <phone-number-id> <6-digit-pin>\n`);
  process.exit(0);
}

// --- register --------------------------------------------------------------

if (!numberId) die('Give the phone number id.', 'npm run number:register -- <phone-number-id> <6-digit-pin>');
if (!/^\d{6}$/.test(pin || '')) {
  die(
    'Give a six-digit PIN.',
    'Choose any six digits and KEEP THEM. This becomes the number\u2019s two-step\n  verification PIN, and re-registering later needs the same one.'
  );
}

const chosen = numbers.find((n) => n.id === numberId);
if (!chosen) {
  die(`No number with id ${numberId} on this business account.`, 'Run npm run number:list to see the ids.');
}
if (chosen.code_verification_status !== 'VERIFIED') {
  die(
    `${chosen.display_phone_number} has not had its ownership verified yet.`,
    'Verify it by SMS in WhatsApp Manager > Phone numbers first, then run this again.'
  );
}

console.log(`  Registering ${chosen.display_phone_number} for the Cloud API...`);

const reg = await graph(`${numberId}/register`, {
  method: 'POST',
  body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
});

if (!reg.ok) {
  const e = reg.body.error || {};
  const detail = e.error_user_msg || e.message || `HTTP ${reg.status}`;
  if (/pin/i.test(detail)) {
    die(
      'Meta rejected the PIN.',
      'If this number was registered before, it already has a PIN and you must use\n  that one. Reset it in WhatsApp Manager > Phone numbers > Two-step verification.'
    );
  }
  die('Registration failed.', detail);
}

console.log(`
  Registered. ${chosen.display_phone_number} can now send.

  Put this in .env and redeploy:

      WHATSAPP_PHONE_NUMBER_ID=${numberId}

  Then confirm with:  npm run check:whatsapp
`);
