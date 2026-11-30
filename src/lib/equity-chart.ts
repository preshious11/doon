// Turns the running total of R into a short row of bars for a plain chart: no chart library is needed.
export type Bar = { from: number; to: number };
export type EquityBars = { bars: Bar[]; zero: number; min: number; max: number };

/** At most `limit` bars; each takes the last running total in its slice. Heights run from 0 (bottom) to 1 (top); `zero` is where 0R sits. */
export function equityBars(totals: readonly number[], limit = 60): EquityBars {
  if (totals.length === 0) return { bars: [], zero: 0, min: 0, max: 0 };
  const size = Math.ceil(totals.length / limit);
  const sampled: number[] = [];
  for (let i = size - 1; i < totals.length + size - 1; i += size) sampled.push(totals[Math.min(i, totals.length - 1)]);
  // The scale comes from every total, so the labels match the real lowest and highest points even when bars are grouped.
  const min = Math.min(0, ...totals);
  const max = Math.max(0, ...totals);
  const span = max - min || 1;
  const at = (v: number) => (v - min) / span;
  return { bars: sampled.map((v) => ({ from: at(0), to: at(v) })), zero: at(0), min, max };
}
