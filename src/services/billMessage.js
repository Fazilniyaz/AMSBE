import { env } from '../config/env.js';
import { formatINR, formatQty, formatDate } from '../utils/format.js';

/**
 * The text that rides along with the bill image. WhatsApp caps image captions
 * at 1024 characters, so a very long bill is trimmed rather than rejected.
 */
export function buildCaption(bill, shop = env.shop) {
  const lines = [];
  lines.push(`*${shop.name}* - ${shop.tagline}`);
  lines.push(shop.address);
  lines.push('');
  lines.push(`Bill No: *${bill.billNo}*`);
  lines.push(`Date: ${formatDate(bill.date)}`);
  if (bill.customerName) lines.push(`Name: ${bill.customerName}`);
  lines.push('');

  for (const item of bill.items || []) {
    const parts = [item.particulars];
    if (item.kg) parts.push(`${formatQty(item.kg)} kg`);
    if (item.rate) parts.push(`@ ${formatINR(item.rate)}`);
    lines.push(`${parts.join('  ')} = Rs. ${formatINR(item.amount)}`);
  }

  lines.push('');
  lines.push(`*TOTAL: Rs. ${formatINR(bill.total)}*`);
  if (bill.notes) {
    lines.push('');
    lines.push(bill.notes);
  }
  lines.push('');
  lines.push('Thank you for your business.');

  const text = lines.join('\n');
  return text.length <= 1024 ? text : `${text.slice(0, 1015)}\n...`;
}

/** Variables for the approved template: {{1}} bill no, {{2}} date, {{3}} total. */
export function buildTemplateParams(bill) {
  return [String(bill.billNo), formatDate(bill.date), `Rs. ${formatINR(bill.total)}`];
}
