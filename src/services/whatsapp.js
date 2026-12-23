import { env, assertWhatsAppConfig } from '../config/env.js';

const GRAPH_BASE = 'https://graph.facebook.com';

function endpoint(suffix) {
  return `${GRAPH_BASE}/${env.whatsapp.apiVersion}/${env.whatsapp.phoneNumberId}/${suffix}`;
}

/**
 * Meta's error messages are written for developers. These are the ones a shop
 * actually hits, rewritten so the person at the counter knows what to do.
 */
const FRIENDLY_ERRORS = {
  131047:
    'This customer has not messaged your WhatsApp number in the last 24 hours, so WhatsApp will not deliver a plain image. Set WHATSAPP_USE_TEMPLATE=true and use your approved template.',
  131030:
    'This number is not in your app\'s test recipient list. Add it under Meta > WhatsApp > API Setup, or switch the app to Live mode.',
  131026: 'That number is not registered on WhatsApp, so the bill cannot be delivered.',
  133010: 'Your sending number is not registered on the WhatsApp Cloud API yet.',
  132001:
    'That template name or language does not exist, or Meta has not approved it yet. Check WHATSAPP_TEMPLATE_NAME and WHATSAPP_TEMPLATE_LANG.',
  132000: 'The template was sent with the wrong number of variables. The bill template expects three.',
  190: 'The WhatsApp access token has expired. Generate a new permanent token from a System User in Meta Business Settings.',
  100: 'Meta rejected the request. If you are sending a template, confirm its header is set to IMAGE.',
  4: 'Meta is rate limiting this number. Wait a moment and send again.',
  80007: 'Meta is rate limiting this number. Wait a moment and send again.',
};

async function graph(url, options, { timeoutMs = 20_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  let text;
  try {
    res = await fetch(url, { ...options, signal: controller.signal });
    text = await res.text();
  } catch (cause) {
    const err = new Error(
      cause.name === 'AbortError'
        ? 'WhatsApp did not respond in time. The bill is saved - try sending again.'
        : `Could not reach WhatsApp: ${cause.message}`
    );
    err.status = 504;
    err.expose = true;
    err.code = 'WHATSAPP_UNREACHABLE';
    throw err;
  } finally {
    clearTimeout(timer);
  }

  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  if (!res.ok) {
    const metaError = body?.error || {};
    const err = new Error(
      FRIENDLY_ERRORS[metaError.code] || metaError.message || `WhatsApp returned HTTP ${res.status}.`
    );
    err.status = 502;
    err.expose = true;
    err.code = 'WHATSAPP_API_ERROR';
    err.meta = {
      code: metaError.code,
      subcode: metaError.error_subcode,
      type: metaError.type,
      detail: metaError.message,
      trace: metaError.fbtrace_id,
    };
    throw err;
  }

  return body;
}

/**
 * Uploads the PNG to Meta and returns a media id. Doing it this way means the
 * bill image never needs a public URL, so sending works from localhost too.
 * Media ids are valid for 30 days, which is far longer than we need.
 */
export async function uploadMedia(buffer, { filename = 'bill.png', mime = 'image/png' } = {}) {
  assertWhatsAppConfig();

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime);
  form.append('file', new Blob([buffer], { type: mime }), filename);

  // Content-Type is deliberately unset so fetch writes the multipart boundary.
  const body = await graph(
    endpoint('media'),
    { method: 'POST', headers: { Authorization: `Bearer ${env.whatsapp.accessToken}` }, body: form },
    { timeoutMs: 30_000 }
  );

  if (!body.id) {
    const err = new Error('WhatsApp accepted the upload but returned no media id.');
    err.status = 502;
    err.expose = true;
    throw err;
  }
  return body.id;
}

async function postMessage(payload) {
  const body = await graph(endpoint('messages'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.whatsapp.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return body?.messages?.[0]?.id || '';
}

/** Free-form image - only delivered inside the 24h customer service window. */
export async function sendImageMessage({ to, mediaId, caption }) {
  assertWhatsAppConfig();
  return postMessage({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'image',
    image: { id: mediaId, ...(caption ? { caption: caption.slice(0, 1024) } : {}) },
  });
}

/** Approved media template - the business-initiated path. */
export async function sendTemplateMessage({ to, mediaId, bodyParams = [] }) {
  assertWhatsAppConfig();

  const components = [{ type: 'header', parameters: [{ type: 'image', image: { id: mediaId } }] }];
  if (bodyParams.length) {
    components.push({
      type: 'body',
      parameters: bodyParams.map((t) => ({ type: 'text', text: String(t) })),
    });
  }

  return postMessage({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: env.whatsapp.templateName,
      language: { code: env.whatsapp.templateLang },
      components,
    },
  });
}

/** Upload once, then send by whichever path is configured. */
export async function sendBill({ to, imageBuffer, caption, templateParams = [], filename = 'bill.png' }) {
  const mediaId = await uploadMedia(imageBuffer, { filename });
  const useTemplate = env.whatsapp.useTemplate;

  const messageId = useTemplate
    ? await sendTemplateMessage({ to, mediaId, bodyParams: templateParams })
    : await sendImageMessage({ to, mediaId, caption });

  return { mediaId, messageId, mode: useTemplate ? 'template' : 'session' };
}
