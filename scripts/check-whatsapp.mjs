/**
 * Checks your Meta credentials before you try to send a real bill, and
 * translates Meta's vague errors into the thing you actually need to fix.
 *
 *   npm run check:whatsapp
 */
import 'dotenv/config';

const id = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const token = process.env.WHATSAPP_ACCESS_TOKEN || '';
const version = process.env.WHATSAPP_API_VERSION || 'v21.0';
const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '';
const useTemplate = ['1', 'true', 'yes', 'on'].includes(
  String(process.env.WHATSAPP_USE_TEMPLATE || '').toLowerCase()
);

console.log('\nChecking WhatsApp credentials\n');

const missing = [];
if (!id) missing.push('WHATSAPP_PHONE_NUMBER_ID');
if (!token) missing.push('WHATSAPP_ACCESS_TOKEN');
if (missing.length) {
  console.error(`  Not set yet: ${missing.join(', ')}`);
  console.error('  Add them to AMSBillingBE/.env - see WHATSAPP-SETUP.md\n');
  process.exit(1);
}

// A phone number ID is a long numeric string. People often paste the phone
// number itself, which fails later with a confusing "unsupported get request".
if (/^\+|\s/.test(id) || id.length < 10) {
  console.error(`  WHATSAPP_PHONE_NUMBER_ID looks like a phone number: "${id}"`);
  console.error('  It must be the "Phone number ID" shown under WhatsApp > API Setup,');
  console.error('  which is a long number with no "+" and no spaces.\n');
  process.exit(1);
}

console.log(`  Phone number ID: ${id}`);
console.log(`  Token: ${token.slice(0, 6)}...${token.slice(-4)} (${token.length} chars)`);
console.log(`  Graph API version: ${version}`);

async function graph(path) {
  const res = await fetch(`https://graph.facebook.com/${version}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { ok: res.ok, status: res.status, body };
}

console.log('\n  Asking Meta about this number...');

const fields = 'display_phone_number,verified_name,quality_rating,code_verification_status,platform_type';
const { ok, status, body } = await graph(`${id}?fields=${fields}`);

if (!ok) {
  const err = body?.error || {};
  console.error('\n  Meta rejected the request.\n');

  if (err.code === 190) {
    console.error('   Cause: The access token is invalid or has expired.');
    console.error('   Fix:   The token on the API Setup page lasts only 24 hours.');
    console.error('          Create a permanent one from a System User - see WHATSAPP-SETUP.md step 4.');
  } else if (err.code === 100) {
    console.error('   Cause: Meta does not recognise that Phone Number ID.');
    console.error('   Fix:   Copy the "Phone number ID" from WhatsApp > API Setup.');
    console.error('          It is NOT the phone number, and NOT the WhatsApp Business Account ID.');
  } else if (err.code === 200 || err.code === 10 || status === 403) {
    console.error('   Cause: The token is valid but has no access to this number.');
    console.error('   Fix:   In Business Settings > System Users, open your system user and');
    console.error('          use "Add Assets" to give it your WhatsApp Business Account with');
    console.error('          full control. Then generate a NEW token.');
  } else {
    console.error(`   HTTP ${status} - unrecognised error.`);
  }

  // Meta's own text usually names the specific cause - the exact moment a
  // token expired, for instance - so show it under the translation.
  if (err.message) console.error(`\n   Meta says: ${err.message}`);
  console.error('');
  process.exit(1);
}

console.log('\n  Credentials work.\n');
console.log(`   Sending as:    ${body.display_phone_number || '(unknown)'}`);
console.log(`   Display name:  ${body.verified_name || '(none set)'}`);
console.log(`   Name status:   ${body.code_verification_status || '(unknown)'}`);
console.log(`   Quality:       ${body.quality_rating || '(not rated yet)'}`);

if (!body.verified_name) {
  console.log('\n   Warning: no approved display name. Meta rejects ALL message');
  console.log('            templates until the number has one.');
}

// --- how long will this token last? ---

// The commonest operational surprise: the API Setup page hands out a 24-hour
// token, so everything works today and breaks tomorrow. Say so now, not then.
const dbg = await graph(
  `debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`
);

if (dbg.ok && dbg.body && dbg.body.data) {
  const d = dbg.body.data;

  if (d.expires_at === 0) {
    console.log('');
    console.log('   Token lifetime: PERMANENT - it never expires.');
  } else if (d.expires_at) {
    const when = new Date(d.expires_at * 1000);
    const hours = Math.round((when.getTime() - Date.now()) / 3600000);
    console.log('');
    console.log(`   Token lifetime: EXPIRES ${when.toLocaleString()} (~${hours}h away)`);
    console.log('   This is a TEMPORARY token. Sending stops when it dies, and on Vercel');
    console.log('   you would have to update the variable and redeploy every time.');
    console.log('   Fix it once: a System User token with expiry "Never".');
    console.log('   See WHATSAPP-SETUP.md step 4.');
  }

  const scopes = d.scopes || [];
  const needed = ['whatsapp_business_messaging', 'whatsapp_business_management'];
  const absent = needed.filter((s) => !scopes.includes(s));
  if (absent.length) {
    console.log('');
    console.log(`   Warning: token is missing ${absent.join(' and ')}.`);
  }
}


// --- templates, when we have the account id to list them ---

if (wabaId) {
  const tpl = await graph(`${wabaId}/message_templates?fields=name,status,category,language&limit=50`);
  if (tpl.ok) {
    const list = tpl.body?.data || [];
    console.log(`\n   Templates (${list.length}):`);
    if (list.length === 0) {
      console.log('     none yet');
    }
    for (const t of list) {
      console.log(`     ${t.status.padEnd(10)} ${t.name} (${t.category}, ${t.language})`);
    }

    const wanted = process.env.WHATSAPP_TEMPLATE_NAME || 'bill_receipt';
    const match = list.find((t) => t.name === wanted && t.status === 'APPROVED');
    if (useTemplate && !match) {
      console.log(`\n   Warning: WHATSAPP_USE_TEMPLATE is on but "${wanted}" is not approved yet.`);
      console.log('            Sending will fail until it is. Set it to false meanwhile.');
    }
  } else {
    console.log('\n   Could not list templates (check WHATSAPP_BUSINESS_ACCOUNT_ID).');
  }
} else {
  console.log('\n   Tip: set WHATSAPP_BUSINESS_ACCOUNT_ID in .env to also list your templates.');
}

console.log(
  `\n   Mode: ${useTemplate ? 'template (business-initiated)' : 'free-form (24-hour window only)'}\n`
);
