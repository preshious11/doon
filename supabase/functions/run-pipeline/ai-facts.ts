// Facts for the text that says how a signal closed, measured by code from what really happened. Pure code, no Deno or network.
// Numbers that are not prices are given as ready words ("about half a day") so the writer has nothing to work out.

const HOUR_WORDS: Record<number, string> = { 1: 'an hour', 2: 'two hours', 3: 'three hours', 4: 'four hours', 5: 'five hours', 6: 'six hours', 7: 'seven hours', 8: 'eight hours', 9: 'nine hours', 10: 'ten hours', 11: 'eleven hours', 12: 'twelve hours' };

/** A length of time as plain words. */
export function durationWords(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return 'a short time';
  if (hours < 0.75) return 'less than an hour';
  if (hours < 1.5) return 'about an hour';
  if (hours < 9.5) return `about ${HOUR_WORDS[Math.round(hours)]}`;
  if (hours < 15) return 'about half a day';
  if (hours < 21) return 'most of a day';
  if (hours < 30) return 'about a day';
  if (hours < 60) return 'about two days';
  if (hours < 100) return 'about three days';
  return 'several days';
}

/** A result in R with no space before the R and a real minus sign: 3R, −1R, 2.98R. */
export function formatR(r: number): string {
  const rounded = Math.round(Math.abs(r) * 100) / 100;
  const body = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${r < 0 && rounded !== 0 ? '−' : ''}${body}R`;
}

const STEP_WORDS: Record<string, string> = {
  entry_reached: 'the entry was reached',
  tp1_hit: 'the first target was reached',
  tp2_hit: 'the second target was reached',
  tp3_hit: 'the third target was reached',
  stopped: 'the stop was hit',
  expired: 'the signal expired',
  manual_closed: 'the signal was closed by hand',
};

type EventRow = { kind: string; price: number | null; occurred_at: string };
type SignalRow = {
  direction: string;
  timeframe: string;
  entry_price: number;
  stop_loss: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
  status: string;
  highest_tp: number | null;
  result_r: number | string | null;
  published_at: string;
  closed_at: string | null;
};

const TIMEFRAME_WORDS: Record<string, string> = { '15m': '15-minute', '1h': '1-hour', '4h': '4-hour', '1d': 'daily' };

/** A price with at least five significant digits, so a small price such as 0.000969 is not rounded to 0.00097. Trailing zeros are dropped. */
export function formatPrice(v: number | string | null | undefined, minDecimals: number): string | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const magnitude = n === 0 ? 0 : Math.floor(Math.log10(Math.abs(n)));
  const decimals = Math.min(10, Math.max(minDecimals, 4 - magnitude));
  const fixed = n.toFixed(decimals);
  if (!fixed.includes('.')) return fixed;
  const [whole, fraction] = fixed.split('.');
  let kept = fraction;
  while (kept.length > minDecimals && kept.endsWith('0')) kept = kept.slice(0, -1);
  return kept.length ? `${whole}.${kept}` : whole;
}

const AFTER_STEP_WORDS: Record<string, string> = {
  entry_reached: 'after the entry was reached',
  tp1_hit: 'after the first target was reached',
  tp2_hit: 'after the second target was reached',
  tp3_hit: 'after the third target was reached',
};

export function buildCloseFacts(row: SignalRow, events: EventRow[], asset: { symbol: string; name: string; price_decimals: number }) {
  const dp = Math.max(asset.price_decimals ?? 2, 2);
  const fmt = (v: number | null | undefined) => formatPrice(v, dp);
  const start = new Date(row.published_at).getTime();
  const hoursBetween = (from: number, at: string) => (new Date(at).getTime() - from) / 3_600_000;
  // Each step says how long after the step before it, so the writer never has to work out a gap.
  let previous = { at: start, label: 'after publication' };
  const steps = events
    .filter((e) => e.kind in STEP_WORDS)
    .map((e) => {
      const step = { step: STEP_WORDS[e.kind], price: fmt(e.price), when: `${durationWords(hoursBetween(previous.at, e.occurred_at))} ${previous.label}` };
      previous = { at: new Date(e.occurred_at).getTime(), label: AFTER_STEP_WORDS[e.kind] ?? 'after the step before' };
      return step;
    });
  const total = row.closed_at ? durationWords(hoursBetween(start, row.closed_at)) : null;
  const highest = row.highest_tp ?? 0;
  const result = formatR(Number(row.result_r ?? 0));
  const targetWord = ['', 'first', 'second', 'third'][highest] ?? 'last';
  const final = row.status === 'stopped' ? 'stopped out' : row.status === 'expired' ? 'expired' : 'reached the last target';
  const closedAfterTarget = highest >= 1 && (row.status === 'stopped' || row.status === 'expired');
  // How the result was counted, worked out here from the outcome rule: once a target is reached, the result is locked at the highest one.
  const resultCounting = closedAfterTarget
    ? `The ${targetWord} target was reached first, and ${row.status === 'stopped' ? 'then the price fell back to the stop' : 'the time then ran out'}. The result counts at the ${targetWord} target: ${result}.`
    : row.status === 'stopped'
      ? `The stop was hit before any target. The result is ${result}.`
      : row.status === 'expired'
        ? `The time ran out before any target or the stop. The result is ${result}.`
        : `The last target was reached. The result is ${result}.`;
  return {
    asset: `${asset.symbol} (${asset.name})`,
    direction: row.direction,
    timeframe: TIMEFRAME_WORDS[row.timeframe] ?? row.timeframe,
    levels: { entry: fmt(row.entry_price), stop: fmt(row.stop_loss), tp1: fmt(row.tp1), tp2: fmt(row.tp2), tp3: fmt(row.tp3) },
    what_happened_in_order: steps,
    final,
    highest_target_reached: highest,
    result,
    how_the_result_was_counted: resultCounting,
    ...(row.status === 'expired' ? { price_when_time_ran_out: fmt(events.find((e) => e.kind === 'expired')?.price) } : {}),
    total_time_from_publication_to_close: total,
  };
}

/** The plain result line shown while no written text has passed, or when none ever does. Built only from real numbers. */
export function plainResultLine(status: string, highestTp: number | null, resultR: number | string | null, templates: { target: string; stopped: string; expired: string }): string {
  const result = formatR(Number(resultR ?? 0));
  if (status === 'stopped') return templates.stopped.replace('{result}', result);
  if (status === 'expired') return templates.expired.replace('{result}', result);
  return templates.target.replace('{n}', String(highestTp ?? 3)).replace('{result}', result);
}

/** Numbers worked out by code from the facts, added before the writer sees them, so the text can use them and the checks accept them. */
export function withDerivedFacts(facts: Record<string, unknown>): Record<string, unknown> {
  const levels = (facts.levels ?? {}) as { entry?: string; stop?: string };
  const entry = Number(levels.entry);
  const stop = Number(levels.stop);
  if (!(entry > 0) || !Number.isFinite(stop)) return facts;
  const percent = Math.round((Math.abs(entry - stop) / entry) * 10000) / 100;
  return { ...facts, derived: { stop_distance_percent: String(percent) } };
}
