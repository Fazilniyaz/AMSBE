/**
 * Creates (or re-submits) the media template that lets the shop send a bill to
 * a customer who has NOT messaged first.
 *
 * Why this exists as a script: a template with an image header cannot be
 * submitted with the image inline. Meta wants a "handle" from its Resumable
 * Upload API, which is a three-call dance - open a session, push the bytes with
 * an `Authorization: OAuth` header rather than `Bearer`, then quote the handle
 * when creating the template. Doing that by hand is where most people give up.
 *
 *   npm run template:create
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../src/config/env.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = path.join(HERE, '..', 'sample-bill.png');

const API = `https://graph.facebook.com/${env.whatsapp.apiVersion}`;
const { accessToken, businessAccountId, appId, templateName, templateLang } = env.whatsapp;

function die(message, hint) {
  console.error(`\n  ${message}`);
  if (hint) console.error(`  ${hint}`);
  console.error('');
  process.exit(1);
}

console.log('\nCreating the WhatsApp bill template\n');

if (!accessToken) die('WHATSAPP_ACCESS_TOKEN is not set.');
if (!businessAccountId) {
  die(
    'WHATSAPP_BUSINESS_ACCOUNT_ID is not set.',
    'It is the "id" at the top of any webhook payload, or WhatsApp Manager > Account tools.'
  );
}
if (!appId) {
  die(
    'WHATSAPP_APP_ID is not set.',
    'It is in the Meta app dashboard URL, and in the webhook payload as account_context.app_id.'
  );
}

// --- 0. the example image Meta reviews the template against -----------------

if (!fs.existsSync(SAMPLE)) {
  console.log('  No sample-bill.png yet, rendering one...');
  const { renderBillPng } = await import('../src/services/billImage.js');
  const buffer = await renderBillPng({
    billNo: 3461,
    date: new Date(),
    customerName: 'K. N. Traders',
    customerPhone: '919843081895',
    notes: '',
    items: [
      { particulars: 'Tomato', rate: 60, kg: 164, amount: 9840 },
      { particulars: 'Onion', rate: 38.5, kg: 80, amount: 3080 },
    ],
    total: 12920,
  });
  fs.writeFileSync(SAMPLE, buffer);
}

const bytes = fs.readFileSync(SAMPLE);
console.log(`  Example image: sample-bill.png (${bytes.length} bytes)`);

// --- 1. open an upload session ----------------------------------------------

const sessionUrl =
  `${API}/${appId}/uploads` +
  `?file_name=bill.png&file_length=${bytes.length}&file_type=image/png` +
  `&access_token=${encodeURIComponent(accessToken)}`;

const sessionRes = await fetch(sessionUrl, { method: 'POST' });
const session = await sessionRes.json().catch(() => ({}));

if (!sessionRes.ok || !session.id) {
  const e = session.error || {};
  if (e.code === 190) die('The access token has expired or is invalid.', 'See WHATSAPP-SETUP.md step 4.');
  if (e.code === 100) die(`Meta did not accept app id ${appId}.`, e.message);
  die(`Could not open an upload session (HTTP ${sessionRes.status}).`, e.message);
}
console.log('  Upload session opened');

// --- 2. push the bytes, and take the handle ---------------------------------

const uploadRes = await fetch(`${API}/${session.id}`, {
  method: 'POST',
  headers: {
    // Deliberately OAuth, not Bearer. The Resumable Upload API rejects Bearer.
    Authorization: `OAuth ${accessToken}`,
    file_offset: '0',
    'Content-Type': 'application/octet-stream',
  },
  body: bytes,
});
const uploaded = await uploadRes.json().catch(() => ({}));

if (!uploadRes.ok || !uploaded.h) {
  die(`The image upload failed (HTTP ${uploadRes.status}).`, uploaded.error?.message);
}
console.log('  Image uploaded, handle received');

// --- 3. submit the template -------------------------------------------------

const shop = env.shop.name;

// Meta rejects a body that starts or ends with a variable, or that puts two
// variables side by side. This wording keeps all three rules satisfied.
const body =
  `Namaskaram. Your bill No {{1}} dated {{2}} from ${shop} is attached above. ` +
  `Total: {{3}}. Thank you for your business.`;

const payload = {
  name: templateName,
  language: templateLang,
  // UTILITY, not MARKETING: a receipt for a completed sale. Marketing costs
  // roughly seven times as much per message and is held to opt-in rules.
  category: 'UTILITY',
  components: [
    { type: 'HEADER', format: 'IMAGE', example: { header_handle: [uploaded.h] } },
    {
      type: 'BODY',
      text: body,
      example: { body_text: [['3461', '21-12-2026', 'Rs. 12,920']] },
    },
    { type: 'FOOTER', text: env.shop.address.slice(0, 60) },
  ],
};

const res = await fetch(`${API}/${businessAccountId}/message_templates`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
const result = await res.json().catch(() => ({}));

if (!res.ok) {
  const e = result.error || {};
  const detail = e.error_user_msg || e.message || `HTTP ${res.status}`;
  if (/already exists/i.test(detail)) {
    die(
      `A template called "${templateName}" already exists in this account.`,
      'Delete it in WhatsApp Manager > Message templates, then run this again.'
    );
  }
  die('Meta refused the template.', detail);
}

console.log(`\n  Submitted: ${templateName} (${templateLang}), category UTILITY`);
console.log(`  Template id: ${result.id}`);
console.log(`  Status: ${result.status || 'PENDING'}`);
console.log(`
  Approval usually takes minutes, occasionally up to 24 hours.
  Check it with:  npm run check:whatsapp

  Once it says APPROVED, set this in .env and redeploy:

      WHATSAPP_USE_TEMPLATE=true

  From then on a bill reaches a customer who has never messaged you.
`);
