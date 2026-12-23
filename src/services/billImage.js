import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { env } from '../config/env.js';
import { formatINR, formatQty, formatDate } from '../utils/format.js';
import { displayPhone } from '../utils/phone.js';

const FONT_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

const COLORS = {
  // The ledger world, so the printed slip and the app agree. Ink and warm
  // rules carry the structure; the one accent is the blue-black of pen ink,
  // kept for the figure that matters most.
  band: '#17150f',
  figure: '#1f3a6e',
  tint: '#f2f0e9',
  ink: '#17150f',
  muted: '#6f6957',
  line: '#cfc9b8',
  lineSoft: '#e4e0d4',
  paper: '#ffffff',
};

let REG = 'sans-serif';
let BOLD = 'sans-serif';
let fontsReady = false;

/**
 * Vercel's Linux runtime ships almost no fonts, so a bundled .ttf is the only
 * way the bill renders the same there as it does on Windows. Falls back to a
 * system font if the files are missing (run `npm run fonts` to restore them).
 */
function registerFonts() {
  if (fontsReady) return;
  fontsReady = true;

  const resolve = (configured, fallbackFile) => {
    const file = configured || fallbackFile;
    return path.isAbsolute(file) ? file : path.join(FONT_DIR, file);
  };

  const regPath = resolve(env.fonts.regular, 'NotoSans-Regular.ttf');
  const boldPath = resolve(env.fonts.bold, 'NotoSans-Bold.ttf');

  if (fs.existsSync(regPath) && GlobalFonts.registerFromPath(regPath, 'BillSans')) {
    REG = 'BillSans';
  }
  if (fs.existsSync(boldPath) && GlobalFonts.registerFromPath(boldPath, 'BillSansBold')) {
    BOLD = 'BillSansBold';
  }

  if (REG === 'sans-serif') {
    const families = (GlobalFonts.families || []).map((f) => f.family);
    const pick =
      families.find((f) => /^(Arial|Helvetica|Segoe UI|DejaVu Sans|Liberation Sans)$/i.test(f)) ||
      families[0];
    if (pick) REG = BOLD = pick;
    console.warn('[billImage] bundled fonts missing, falling back to', REG);
  }
}

function font(size, bold = false) {
  return `${bold ? '600 ' : ''}${size}px "${bold ? BOLD : REG}"`;
}

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function line(ctx, x1, y1, x2, y2, color = COLORS.line, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  // Half-pixel offset keeps 1px rules crisp instead of blurred across two rows.
  const off = width % 2 === 1 ? 0.5 : 0;
  ctx.moveTo(x1, y1 + off);
  ctx.lineTo(x2, y2 + off);
  ctx.stroke();
}

/** Shorten text with an ellipsis so a long item name can never overflow its column. */
function fit(ctx, text, maxWidth) {
  const s = String(text ?? '');
  if (ctx.measureText(s).width <= maxWidth) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}...`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo)}...`;
}

function drawCell(ctx, text, x, w, baseline, align, padding = 16) {
  const value = fit(ctx, text, w - padding * 2);
  if (align === 'right') {
    ctx.textAlign = 'right';
    ctx.fillText(value, x + w - padding, baseline);
  } else if (align === 'center') {
    ctx.textAlign = 'center';
    ctx.fillText(value, x + w / 2, baseline);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(value, x + padding, baseline);
  }
  ctx.textAlign = 'left';
}

/**
 * Renders the bill as a PNG buffer, laid out like the shop's paper slip:
 * Rate | Particulars | K.g | Amount, with a TOTAL row underneath.
 */
export function renderBillPng(bill, shop = env.shop) {
  registerFonts();

  const items = Array.isArray(bill.items) ? bill.items : [];
  // Keep a minimum body height so a one-line bill still looks like a bill.
  const rowCount = Math.max(items.length, 6);

  const W = 1080;
  const PAD = 52;
  const HEADER_H = 232;
  const META_H = 152;
  const THEAD_H = 62;
  const ROW_H = 60;
  const TOTAL_H = 78;
  const FOOTER_H = 206;
  const H = HEADER_H + META_H + THEAD_H + rowCount * ROW_H + TOTAL_H + FOOTER_H;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // ---------- header ----------
  const monoSize = 112;
  ctx.fillStyle = COLORS.band;
  roundRect(ctx, PAD, 46, monoSize, monoSize, 20);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = font(36, true);
  ctx.textAlign = 'center';
  ctx.fillText(String(shop.monogram || 'AMS').slice(0, 4), PAD + monoSize / 2, 46 + monoSize / 2 + 13);
  ctx.textAlign = 'left';

  const textX = PAD + monoSize + 28;
  ctx.fillStyle = COLORS.band;
  ctx.font = font(60, true);
  ctx.fillText(fit(ctx, shop.name, 560), textX, 108);

  ctx.fillStyle = COLORS.ink;
  ctx.font = font(27, true);
  ctx.fillText(fit(ctx, shop.tagline, 560), textX, 150);

  ctx.fillStyle = COLORS.muted;
  ctx.font = font(25);
  ctx.fillText(fit(ctx, shop.address, 620), textX, 190);

  // Shop phone numbers, right aligned against the header.
  ctx.textAlign = 'right';
  ctx.font = font(25);
  ctx.fillStyle = COLORS.ink;
  const phones = (shop.phones || []).slice(0, 2);
  phones.forEach((p, i) => ctx.fillText(p, W - PAD, 80 + i * 36));
  ctx.textAlign = 'left';

  line(ctx, PAD, HEADER_H - 16, W - PAD, HEADER_H - 16, COLORS.band, 3);

  // ---------- bill meta ----------
  let y = HEADER_H + 24;
  const labelFont = font(24);
  const valueFont = font(28, true);

  const metaPair = (label, value, x, align = 'left') => {
    ctx.textAlign = align;
    ctx.fillStyle = COLORS.muted;
    ctx.font = labelFont;
    ctx.fillText(label, x, y);
    ctx.fillStyle = COLORS.ink;
    ctx.font = valueFont;
    ctx.fillText(value || '-', x, y + 36);
    ctx.textAlign = 'left';
  };

  metaPair('Bill No.', String(bill.billNo ?? ''), PAD);
  metaPair('Date', formatDate(bill.date), W - PAD, 'right');

  y += 74;
  metaPair('Name', bill.customerName || '-', PAD);
  if (bill.customerPhone) {
    metaPair('Phone', displayPhone(bill.customerPhone, env.whatsapp.defaultCountryCode), W - PAD, 'right');
  }

  // ---------- table ----------
  const tableTop = HEADER_H + META_H;
  const innerW = W - PAD * 2;
  const cols = [
    { key: 'rate', label: 'Rate', w: 130, align: 'right' },
    { key: 'particulars', label: 'Particulars', w: 436, align: 'left' },
    { key: 'kg', label: 'K.g', w: 160, align: 'right' },
    { key: 'amount', label: 'Amount', w: 250, align: 'right' },
  ];

  const xs = [];
  let cx = PAD;
  for (const c of cols) {
    xs.push(cx);
    cx += c.w;
  }

  // header band
  ctx.fillStyle = COLORS.band;
  ctx.fillRect(PAD, tableTop, innerW, THEAD_H);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(26, true);
  cols.forEach((c, i) => drawCell(ctx, c.label, xs[i], c.w, tableTop + 41, c.align));

  // rows
  const bodyTop = tableTop + THEAD_H;
  for (let i = 0; i < rowCount; i += 1) {
    const rowY = bodyTop + i * ROW_H;
    const item = items[i];

    if (i % 2 === 1) {
      ctx.fillStyle = '#faf9f5';
      ctx.fillRect(PAD, rowY, innerW, ROW_H);
    }

    if (item) {
      const baseline = rowY + 39;
      ctx.font = font(27);
      ctx.fillStyle = COLORS.ink;
      drawCell(ctx, item.rate ? formatINR(item.rate) : '', xs[0], cols[0].w, baseline, 'right');
      drawCell(ctx, item.particulars || '', xs[1], cols[1].w, baseline, 'left');
      drawCell(ctx, item.kg ? formatQty(item.kg) : '', xs[2], cols[2].w, baseline, 'right');
      ctx.font = font(27, true);
      drawCell(ctx, formatINR(item.amount), xs[3], cols[3].w, baseline, 'right');
    }

    line(ctx, PAD, rowY + ROW_H, W - PAD, rowY + ROW_H, COLORS.lineSoft, 1);
  }

  // column separators, drawn once over the whole body
  const bodyBottom = bodyTop + rowCount * ROW_H;
  for (let i = 1; i < cols.length; i += 1) {
    ctx.strokeStyle = COLORS.lineSoft;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xs[i] + 0.5, tableTop);
    ctx.lineTo(xs[i] + 0.5, bodyBottom);
    ctx.stroke();
  }

  // outer border
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD + 1, tableTop + 1, innerW - 2, bodyBottom - tableTop - 2);

  // ---------- total ----------
  const totalY = bodyBottom;
  ctx.fillStyle = COLORS.tint;
  ctx.fillRect(PAD, totalY, innerW, TOTAL_H);
  ctx.strokeStyle = COLORS.band;
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD + 1, totalY + 1, innerW - 2, TOTAL_H - 2);

  ctx.fillStyle = COLORS.figure;
  ctx.font = font(30, true);
  drawCell(ctx, 'TOTAL', xs[0], cols[0].w + cols[1].w + cols[2].w, totalY + 50, 'right');
  ctx.font = font(36, true);
  drawCell(ctx, formatINR(bill.total), xs[3], cols[3].w, totalY + 52, 'right');

  // ---------- footer ----------
  const footTop = totalY + TOTAL_H;
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(23);
  if (bill.notes) ctx.fillText(fit(ctx, bill.notes, innerW - 320), PAD, footTop + 44);
  ctx.fillText('Thank you for your business.', PAD, footTop + (bill.notes ? 84 : 44));

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.ink;
  ctx.font = font(26, true);
  ctx.fillText(`For ${shop.name}`, W - PAD, footTop + 44);
  line(ctx, W - PAD - 300, footTop + 136, W - PAD, footTop + 136, COLORS.line, 1);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(21);
  ctx.fillText('Authorised Signatory', W - PAD, footTop + 166);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}
