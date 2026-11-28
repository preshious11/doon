// How a trade is going, from the person's side. One rule for the whole app:
//   result % = (current - entry) / entry for a buy, (entry - current) / entry for a sell.
// In profit is green with a plus, in loss is red with a minus, flat is grey with no sign. The same for buys and sells.
// This is never the price direction: a sell that is going well shows green and a plus even though the price is falling.

export type ResultTone = 'positive' | 'negative' | 'neutral';

export type TradeResult = {
  /** Signed result in percent (positive means in profit). */
  pct: number;
  tone: ResultTone;
  /** Display text such as "+1.24%", "−0.80%" or "0.00%". */
  label: string;
  /** How far along the bar is, 0 to 100. */
  progressPct: number;
  /** Green when in profit (toward the target), red when in loss (toward the stop), grey when flat. */
  progressTone: ResultTone;
  /** What the bar is measuring toward. */
  progressToward: 'target' | 'stop' | 'none';
};

const FLAT_BELOW_PCT = 0.005; // anything that rounds to 0.00% counts as flat

export function formatResult(pct: number): { label: string; tone: ResultTone } {
  if (!Number.isFinite(pct) || Math.abs(pct) < FLAT_BELOW_PCT) return { label: '0.00%', tone: 'neutral' };
  return pct > 0
    ? { label: `+${pct.toFixed(2)}%`, tone: 'positive' }
    : { label: `−${Math.abs(pct).toFixed(2)}%`, tone: 'negative' };
}

export function tradeResult(input: {
  side: 'buy' | 'sell';
  entry: number;
  stop: number;
  target: number;
  current: number | null | undefined;
}): TradeResult | null {
  const { side, entry, stop, target, current } = input;
  if (current == null || ![entry, stop, target, current].every(Number.isFinite) || entry <= 0 || current <= 0) return null;

  const favourable = side === 'buy' ? current - entry : entry - current;
  const pct = (favourable / entry) * 100;
  const { label, tone } = formatResult(pct);

  if (tone === 'neutral') {
    return { pct, tone, label, progressPct: 0, progressTone: 'neutral', progressToward: 'none' };
  }
  if (tone === 'positive') {
    const span = Math.abs(target - entry);
    const done = span === 0 ? 0 : favourable / span;
    return { pct, tone, label, progressPct: clamp(done), progressTone: 'positive', progressToward: 'target' };
  }
  const risk = Math.abs(entry - stop);
  const adverse = -favourable;
  const gone = risk === 0 ? 0 : adverse / risk;
  return { pct, tone, label, progressPct: clamp(gone), progressTone: 'negative', progressToward: 'stop' };
}

function clamp(fraction: number): number {
  return Math.max(0, Math.min(100, Math.round(fraction * 100)));
}
