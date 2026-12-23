import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Bill } from '../models/Bill.js';
import { nextSequence } from '../models/Counter.js';
import { env } from '../config/env.js';
import { renderBillPng } from '../services/billImage.js';
import { buildCaption, buildTemplateParams } from '../services/billMessage.js';
import { sendBill } from '../services/whatsapp.js';
import { normalizePhone, isValidPhone } from '../utils/phone.js';
import { round2 } from '../utils/format.js';
import { asyncHandler, badRequest, notFoundError } from '../middleware/errors.js';

export const billsRouter = Router();

// Rendering a draft touches no data, so it is mounted ahead of the database
// gate - no cold-start Mongo connect just to draw a picture.
export const previewRouter = Router();

const itemInput = z.object({
  particulars: z.string().trim().min(1, 'Particulars cannot be empty').max(120),
  rate: z.coerce.number().min(0).default(0),
  kg: z.coerce.number().min(0).default(0),
  // Blank must mean "work it out from rate x kg". Without this preprocess,
  // z.coerce.number() would turn an empty string into a very real 0.
  amount: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce.number().min(0).optional()
  ),
});

const billInput = z.object({
  // A yyyy-mm-dd value is pinned to local noon so that a timezone offset can
  // never shift the printed bill onto the day before or after.
  date: z.preprocess((v) => {
    if (typeof v === 'string') {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    }
    return v;
  }, z.coerce.date().optional()),
  customerName: z.string().trim().max(120).optional().default(''),
  customerPhone: z.string().trim().max(32).optional().default(''),
  items: z.array(itemInput).min(1, 'Add at least one row'),
  notes: z.string().trim().max(500).optional().default(''),
});

/** The client never decides money: amounts and the total are recomputed here. */
function normalizeItems(items) {
  return items.map((item) => {
    const hasAmount = item.amount !== undefined && item.amount !== '' && item.amount !== null;
    const amount = hasAmount ? round2(item.amount) : round2((item.rate || 0) * (item.kg || 0));
    return {
      particulars: item.particulars,
      rate: round2(item.rate || 0),
      kg: round2(item.kg || 0),
      amount,
    };
  });
}

function resolvePhone(raw, { required = false } = {}) {
  const digits = raw ? normalizePhone(raw, env.whatsapp.defaultCountryCode) : '';
  if (!digits) {
    if (required) throw badRequest('Enter the customer\'s WhatsApp number.', 'PHONE_REQUIRED');
    return '';
  }
  if (!isValidPhone(digits)) {
    throw badRequest(
      `"${raw}" does not look like a valid WhatsApp number. Use 10 digits, or include the country code.`,
      'PHONE_INVALID'
    );
  }
  return digits;
}

async function loadBill(id) {
  if (!mongoose.isValidObjectId(id)) throw notFoundError('That bill does not exist.');
  const bill = await Bill.findById(id);
  if (!bill) throw notFoundError('That bill does not exist.');
  return bill;
}

/** POST /api/bills - save a new bill and reserve its number. */
billsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = billInput.parse(req.body);
    const items = normalizeItems(input.items);
    const total = round2(items.reduce((sum, i) => sum + i.amount, 0));
    const customerPhone = resolvePhone(input.customerPhone);

    const billNo = await nextSequence('bill', env.billStartNo);

    const bill = await Bill.create({
      billNo,
      date: input.date || new Date(),
      customerName: input.customerName,
      customerPhone,
      items,
      total,
      notes: input.notes,
    });

    res.status(201).json({ bill });
  })
);

/** POST /api/bills/preview - render the image without saving or numbering. */
previewRouter.post(
  '/preview',
  asyncHandler(async (req, res) => {
    const input = billInput.parse(req.body);
    const items = normalizeItems(input.items);
    const total = round2(items.reduce((sum, i) => sum + i.amount, 0));

    const png = renderBillPng(
      {
        billNo: req.body?.billNo ?? '--',
        date: input.date || new Date(),
        customerName: input.customerName,
        customerPhone: input.customerPhone
          ? normalizePhone(input.customerPhone, env.whatsapp.defaultCountryCode)
          : '',
        items,
        total,
        notes: input.notes,
      },
      env.shop
    );

    res.type('png').set('Cache-Control', 'no-store').send(png);
  })
);

/** GET /api/bills - paged history with search. */
billsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const search = String(req.query.search || '').trim();

    const filter = {};
    if (search) {
      const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(safe, 'i');
      filter.$or = [{ customerName: rx }, { 'items.particulars': rx }, { customerPhone: rx }];
      if (/^\d+$/.test(search)) filter.$or.push({ billNo: Number(search) });
    }

    const status = String(req.query.status || '');
    if (['not_sent', 'sent', 'failed'].includes(status)) filter['whatsapp.status'] = status;

    const [bills, total] = await Promise.all([
      Bill.find(filter)
        .sort({ billNo: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Bill.countDocuments(filter),
    ]);

    res.json({ bills, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
  })
);

/** GET /api/bills/:id */
billsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ bill: await loadBill(req.params.id) });
  })
);

/** GET /api/bills/:id/image.png - the exact image the customer receives. */
billsRouter.get(
  '/:id/image.png',
  asyncHandler(async (req, res) => {
    const bill = await loadBill(req.params.id);
    const png = renderBillPng(bill.toObject(), env.shop);
    res
      .type('png')
      .set('Cache-Control', 'private, max-age=300')
      .set('Content-Disposition', `inline; filename="bill-${bill.billNo}.png"`)
      .send(png);
  })
);

/** POST /api/bills/:id/send - render, upload to Meta, deliver on WhatsApp. */
billsRouter.post(
  '/:id/send',
  asyncHandler(async (req, res) => {
    const bill = await loadBill(req.params.id);

    // An override lets the counter correct a wrong number without re-keying the bill.
    const to = req.body?.phone
      ? resolvePhone(req.body.phone, { required: true })
      : resolvePhone(bill.customerPhone, { required: true });

    const plain = bill.toObject();
    const imageBuffer = renderBillPng(plain, env.shop);

    try {
      const { mediaId, messageId, mode } = await sendBill({
        to,
        imageBuffer,
        caption: buildCaption(plain, env.shop),
        templateParams: buildTemplateParams(plain),
        filename: `bill-${bill.billNo}.png`,
      });

      bill.customerPhone = to;
      bill.whatsapp.status = 'sent';
      bill.whatsapp.mediaId = mediaId;
      bill.whatsapp.messageId = messageId;
      bill.whatsapp.error = '';
      bill.whatsapp.sentAt = new Date();
      bill.whatsapp.attempts = (bill.whatsapp.attempts || 0) + 1;
      await bill.save();

      res.json({ bill, mode });
    } catch (err) {
      // Record the failure so history shows what went wrong, then surface it.
      bill.customerPhone = to;
      bill.whatsapp.status = 'failed';
      bill.whatsapp.error = err.message;
      bill.whatsapp.attempts = (bill.whatsapp.attempts || 0) + 1;
      await bill.save();
      throw err;
    }
  })
);
