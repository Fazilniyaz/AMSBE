import 'dotenv/config';

function bool(v, fallback = false) {
  if (v === undefined || v === null || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).trim().toLowerCase());
}

function int(v, fallback) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function list(v, fallback = []) {
  if (!v) return fallback;
  return String(v).split(',').map((s) => s.trim()).filter(Boolean);
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isServerless: Boolean(process.env.VERCEL),
  port: int(process.env.PORT, 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ams_billing',

  // "*" allows any origin (handy before you know the Vercel URL).
  corsOrigins: list(process.env.CORS_ORIGINS, ['http://localhost:3000']),

  // Bill numbering continues the paper book: 3454 was the last printed slip,
  // so the first bill this app creates is 3455.
  billStartNo: int(process.env.BILL_START_NO, 3455),

  shop: {
    name: process.env.SHOP_NAME || 'AMS & SON',
    tagline: process.env.SHOP_TAGLINE || 'VEGETABLE MERCHANT',
    address: process.env.SHOP_ADDRESS || 'K-1, T.K.Market, Coimbatore -1.',
    phones: list(process.env.SHOP_PHONES, ['98430 81895', '99438 50350']),
    monogram: process.env.SHOP_MONOGRAM || 'AMS',
  },

  // Bundled .ttf files keep the rendered bill identical on Windows and on
  // Vercel's Linux runtime, which ships almost no fonts. See `npm run fonts`.
  fonts: {
    regular: process.env.BILL_FONT_REGULAR || '',
    bold: process.env.BILL_FONT_BOLD || '',
  },

  auth: {
    // One shop, one passcode. Kept out of the repo and read from the
    // environment so it can be rotated without a code change.
    passcode: process.env.AUTH_PASSCODE || '',
    secret: process.env.AUTH_SESSION_SECRET || '',
    sessionHours: int(process.env.AUTH_SESSION_HOURS, 720),
  },
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    // Free-form image messages only reach a customer inside the 24h window that
    // opens when THEY message you. Business-initiated bills need an approved
    // media template -> set WHATSAPP_USE_TEMPLATE=true once Meta approves it.
    useTemplate: bool(process.env.WHATSAPP_USE_TEMPLATE, false),
    templateName: process.env.WHATSAPP_TEMPLATE_NAME || 'bill_receipt',
    templateLang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    defaultCountryCode: process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91',
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
    appId: process.env.WHATSAPP_APP_ID || '',
  },
};

export function whatsAppConfigErrors() {
  const missing = [];
  if (!env.whatsapp.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  if (!env.whatsapp.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
  return missing;
}

export function assertWhatsAppConfig() {
  const missing = whatsAppConfigErrors();
  if (missing.length) {
    const err = new Error(
      `WhatsApp is not configured yet. Set ${missing.join(' and ')} in the backend environment.`
    );
    err.status = 503;
    err.expose = true;
    err.code = 'WHATSAPP_NOT_CONFIGURED';
    throw err;
  }
}

/**
 * Problems worth shouting about at startup. A short passcode is the one that
 * matters: the login limiter slows an attacker down, but on serverless each
 * instance counts separately, so length is what actually carries the weight.
 */
export function authConfigWarnings() {
  const warnings = [];
  if (!env.auth.passcode) warnings.push('AUTH_PASSCODE is not set - nobody can sign in.');
  else if (env.auth.passcode.length < 6) {
    warnings.push(
      `AUTH_PASSCODE is only ${env.auth.passcode.length} characters. Use at least 6.`
    );
  }
  if (!env.auth.secret) warnings.push('AUTH_SESSION_SECRET is not set - nobody can sign in.');
  else if (env.auth.secret.length < 32) {
    warnings.push('AUTH_SESSION_SECRET is short. Use 32+ random characters.');
  }
  return warnings;
}
