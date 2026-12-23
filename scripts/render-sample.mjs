import fs from 'node:fs';
import path from 'node:path';
import { renderBillPng } from '../src/services/billImage.js';
import { env } from '../src/config/env.js';

const sample = {
  billNo: 3455,
  date: new Date('2026-12-09'),
  customerName: 'K. N. Traders',
  customerPhone: '919843081895',
  items: [
    { particulars: 'Tomato 55,55,54', rate: 60, kg: 164, amount: 9840 },
    { particulars: 'Onion (big)', rate: 42, kg: 250, amount: 10500 },
    { particulars: 'Carrot', rate: 38.5, kg: 86.5, amount: 3330 },
  ],
  total: 23670,
  notes: 'Payment due in 7 days.',
};

const out = path.resolve(process.argv[2] || 'sample-bill.png');
const t0 = Date.now();
const png = renderBillPng(sample, env.shop);
fs.writeFileSync(out, png);
console.log(`rendered ${out} - ${png.length} bytes in ${Date.now() - t0}ms`);
