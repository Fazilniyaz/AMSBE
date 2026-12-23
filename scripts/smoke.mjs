/**
 * End-to-end check against a running API. Creates bills, reads them back,
 * renders the image, and confirms the server does its own arithmetic.
 *
 *   npm run dev:db   # terminal 1
 *   npm run dev      # terminal 2
 *   npm run smoke    # terminal 3
 */
import 'dotenv/config';

const BASE = process.env.SMOKE_BASE_URL || 'http://localhost:4000';

/** Filled in by the login step; every protected call carries it. */
let token = null;
const authHeaders = () => (token ? { Authorization: `Bearer ${token}` } : {});

let passed = 0;
let failed = 0;

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function json(path, init) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(init?.headers || {}) },
  });
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { res, body };
}

console.log(`\nSmoke test against ${BASE}\n`);

// 1. health
{
  const { res, body } = await json('/api/health');
  check('health responds 200', res.status === 200, `got ${res.status}`);
  check('health reports ok', body.ok === true);
}

// 1b. the login gate
{
  const locked = await json('/api/bills?limit=1');
  check('bills are refused without a session', locked.res.status === 401, `got ${locked.res.status}`);

  const shop = await json('/api/shop');
  check('shop identity is public', shop.res.status === 200 && Boolean(shop.body?.shop?.name));
  check('shop identity leaks no config', shop.body?.whatsapp === undefined);

  const wrong = await json('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ passcode: '000000-definitely-not-it' }),
  });
  check('a wrong passcode is refused', wrong.res.status === 401, `got ${wrong.res.status}`);
  check('a wrong passcode returns no token', !wrong.body?.token);

  const passcode = process.env.AUTH_PASSCODE;
  if (!passcode) {
    check('AUTH_PASSCODE is set for the smoke run', false, 'set it in .env');
  } else {
    const ok = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    check('the right passcode signs in', ok.res.status === 200, `got ${ok.res.status}`);
    check('login returns a token', typeof ok.body?.token === 'string' && ok.body.token.length > 20);
    token = ok.body?.token ?? null;

    const me = await json('/api/auth/me');
    check('the token is accepted', me.res.status === 200 && me.body?.ok === true);

    const bad = await json('/api/auth/me', { headers: { Authorization: 'Bearer v1.forged.signature' } });
    check('a forged token is refused', bad.res.status === 401, `got ${bad.res.status}`);
  }
}

// 2. config
{
  const { body } = await json('/api/config');
  check('config returns shop name', Boolean(body?.shop?.name));
  check('config reports whatsapp readiness', typeof body?.whatsapp?.configured === 'boolean');
}

// 3. create a bill - the server must compute amount and total itself
let created;
{
  const { res, body } = await json('/api/bills', {
    method: 'POST',
    body: JSON.stringify({
      date: '2026-12-09',
      customerName: 'Smoke Test Traders',
      customerPhone: '98430 81895',
      items: [
        { particulars: 'Tomato', rate: 60, kg: 164 },        // 9840
        { particulars: 'Onion', rate: 42, kg: 250 },          // 10500
        { particulars: 'Hand-priced lot', rate: 0, kg: 0, amount: 1234.5 },
      ],
      notes: 'smoke test',
    }),
  });
  created = body.bill;
  check('create returns 201', res.status === 201, `got ${res.status}`);
  check('amount computed as rate x kg', created?.items?.[0]?.amount === 9840, String(created?.items?.[0]?.amount));
  check('explicit amount is kept', created?.items?.[2]?.amount === 1234.5, String(created?.items?.[2]?.amount));
  check('total summed server-side', created?.total === 21574.5, String(created?.total));
  check('phone normalised to E.164 digits', created?.customerPhone === '919843081895', created?.customerPhone);
  check('whatsapp starts as not_sent', created?.whatsapp?.status === 'not_sent');
}

// 4. bill numbers must not collide, even in parallel
{
  const body = JSON.stringify({ items: [{ particulars: 'Beans', rate: 10, kg: 2 }] });
  const results = await Promise.all(
    Array.from({ length: 5 }, () => json('/api/bills', { method: 'POST', body }))
  );
  const numbers = results.map((r) => r.body?.bill?.billNo);
  check('5 parallel bills all created', results.every((r) => r.res.status === 201));
  check('bill numbers are unique', new Set(numbers).size === 5, numbers.join(','));
}

// 5. read back
{
  const { body } = await json(`/api/bills/${created.id}`);
  check('bill reads back by id', body?.bill?.billNo === created.billNo);
}

// 6. history + search
{
  const { body } = await json('/api/bills?limit=50');
  check('history lists bills', Array.isArray(body.bills) && body.bills.length >= 6, String(body?.total));
  check('history sorted newest first', body.bills[0]?.billNo >= body.bills[1]?.billNo);

  const { body: searched } = await json(`/api/bills?search=${encodeURIComponent('Smoke Test')}`);
  check('search finds by customer name', searched.bills?.some((b) => b.id === created.id));

  const { body: byNo } = await json(`/api/bills?search=${created.billNo}`);
  check('search finds by bill number', byNo.bills?.some((b) => b.id === created.id));
}

// 7. rendered image
{
  const res = await fetch(`${BASE}/api/bills/${created.id}/image.png`, {
    headers: authHeaders(),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const isPng = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  check('image endpoint returns 200', res.status === 200, `got ${res.status}`);
  check('image is a real PNG', isPng, buf.subarray(0, 8).toString('hex'));
  check('image is a sensible size', buf.length > 10_000, `${buf.length} bytes`);
}

// 8. preview without saving
{
  const before = await json('/api/bills?limit=1');
  const res = await fetch(`${BASE}/api/bills/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ items: [{ particulars: 'Preview only', rate: 5, kg: 3 }] }),
  });
  const after = await json('/api/bills?limit=1');
  check('preview returns an image', res.status === 200 && res.headers.get('content-type')?.includes('png'));
  check('preview does not save a bill', before.body.total === after.body.total);
}

// 9. validation
{
  const { res, body } = await json('/api/bills', {
    method: 'POST',
    body: JSON.stringify({ items: [] }),
  });
  check('empty bill is rejected', res.status === 400, `got ${res.status}`);
  check('validation names the problem', body?.error?.code === 'VALIDATION_ERROR', body?.error?.code);

  const bad = await json('/api/bills', {
    method: 'POST',
    body: JSON.stringify({ customerPhone: '123', items: [{ particulars: 'x', rate: 1, kg: 1 }] }),
  });
  check('bad phone is rejected', bad.res.status === 400, `got ${bad.res.status}`);
}

// 10. a send attempt must always be explained and recorded, never swallowed
{
  const { res, body } = await json(`/api/bills/${created.id}/send`, { method: 'POST' });
  const configured = (await json('/api/config')).body?.whatsapp?.configured;
  const { body: after } = await json(`/api/bills/${created.id}`);
  const wa = after?.bill?.whatsapp;

  if (!configured) {
    check('send reports missing config, not a crash', res.status === 503, `got ${res.status}`);
    check('error names the env vars', /WHATSAPP_/.test(body?.error?.message || ''), body?.error?.message);
    check('failure recorded on the bill', wa?.status === 'failed', wa?.status);
  } else if (res.status === 200) {
    check('a delivered send is recorded as sent', wa?.status === 'sent', wa?.status);
  } else {
    // This bill carries an invented phone number, so a configured send is
    // SUPPOSED to be refused. What is worth testing is that the refusal
    // arrives explained and written onto the bill, rather than swallowed.
    check(
      'a refused send explains itself',
      typeof body?.error?.message === 'string' && body.error.message.length > 10,
      body?.error?.message
    );
    check('a refused send is recorded as failed', wa?.status === 'failed', wa?.status);
    check('the reason is stored on the bill', Boolean(wa?.error), wa?.error);
  }

  check('the attempt was counted', (wa?.attempts ?? 0) >= 1, String(wa?.attempts));
}

// 11. unknown ids
{
  const { res } = await json('/api/bills/not-a-real-id');
  check('bad id returns 404', res.status === 404, `got ${res.status}`);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
