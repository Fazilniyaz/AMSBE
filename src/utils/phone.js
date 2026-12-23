/**
 * WhatsApp Cloud API wants a bare international number: digits only, country
 * code included, no '+', no spaces. A shop types "98430 81895" or
 * "+91 98430-81895" or "098430 81895" - all three must land on 919843081895.
 */
export function normalizePhone(raw, defaultCountryCode = '91') {
  if (raw === undefined || raw === null) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';

  // Drop the trunk prefix used for domestic dialling, and 00 used for ISD.
  digits = digits.replace(/^0+/, '');

  // A bare local number gets the shop's country code.
  if (digits.length === 10) digits = `${defaultCountryCode}${digits}`;

  return digits;
}

export function isValidPhone(digits) {
  return /^[1-9]\d{9,14}$/.test(String(digits || ''));
}

/** 919843081895 -> +91 98430 81895 (display only, never sent to Meta). */
export function displayPhone(digits, defaultCountryCode = '91') {
  const d = String(digits || '');
  if (!d) return '';
  if (d.startsWith(defaultCountryCode) && d.length === defaultCountryCode.length + 10) {
    const local = d.slice(defaultCountryCode.length);
    return `+${defaultCountryCode} ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return `+${d}`;
}
