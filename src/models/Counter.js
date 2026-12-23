import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const Counter =
  mongoose.models.Counter || mongoose.model('Counter', counterSchema);

/**
 * Atomically reserve the next number in a named sequence. `$inc` with `upsert`
 * is a single document operation, so two bills saved at the same instant can
 * never be handed the same number. The first call returns `startAt`.
 */
export async function nextSequence(name, startAt = 1) {
  const doc = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return doc.seq + startAt - 1;
}
