import mongoose from 'mongoose';

const itemSchema = new mongoose.Schema(
  {
    particulars: { type: String, required: true, trim: true, maxlength: 120 },
    rate: { type: Number, default: 0, min: 0 },
    kg: { type: Number, default: 0, min: 0 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const billSchema = new mongoose.Schema(
  {
    billNo: { type: Number, required: true, unique: true },
    date: { type: Date, required: true },
    customerName: { type: String, trim: true, default: '', maxlength: 120 },
    // Stored as plain digits with country code, e.g. 919843081895 - the exact
    // shape the WhatsApp Cloud API expects, so no reformatting at send time.
    customerPhone: { type: String, trim: true, default: '' },
    items: {
      type: [itemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'A bill needs at least one row'],
    },
    total: { type: Number, required: true, min: 0 },
    notes: { type: String, trim: true, default: '', maxlength: 500 },
    whatsapp: {
      status: {
        type: String,
        enum: ['not_sent', 'sent', 'failed'],
        default: 'not_sent',
      },
      messageId: { type: String, default: '' },
      mediaId: { type: String, default: '' },
      error: { type: String, default: '' },
      sentAt: { type: Date, default: null },
      attempts: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

billSchema.index({ createdAt: -1 });
billSchema.index({ customerPhone: 1, createdAt: -1 });
billSchema.index({ 'whatsapp.status': 1, createdAt: -1 });

billSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    ret.id = ret._id?.toString();
    delete ret._id;
    return ret;
  },
});

export const Bill = mongoose.models.Bill || mongoose.model('Bill', billSchema);
