/**
 * Indian digit grouping, keeping decimals only when they carry meaning:
 *   537906  -> 5,37,906
 *   9840    -> 9,840
 *   38.5    -> 38.5
 *   3330.25 -> 3,330.25
 */
export function formatINR(value, decimals = 2) {
  const n = Number(value) || 0;
  const neg = n < 0;
  const fixed = Math.abs(n).toFixed(decimals);
  const [intRaw, fracRaw = ''] = fixed.split('.');
  const frac = fracRaw.replace(/0+$/, '');

  let grouped;
  if (intRaw.length <= 3) {
    grouped = intRaw;
  } else {
    const last3 = intRaw.slice(-3);
    const rest = intRaw.slice(0, -3);
    grouped = `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
  }

  return `${neg ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}

/** Trim trailing zeros so 164.000 prints as 164 but 86.5 stays 86.5 */
export function formatQty(value) {
  const n = Number(value) || 0;
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(3)));
}

export function formatDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}

/** Keep money rounding in exactly one place. */
export function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}
