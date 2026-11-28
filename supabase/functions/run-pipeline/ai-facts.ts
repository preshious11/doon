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

export function buildCloseFacts(row: SignalRow, events: EventRow[], asset: { symbol: string; name: string; price_decimals: number }) {
  const dp = Math.max(asset.price_decimals ?? 2, 2);
  const fmt = (v: number | null | undefined) => (v === null || v === undefined ? null : Number(v).toFixed(dp));
  const start = new Date(row.published_at).getTime();
  const hoursAfter = (at: string) => (new Date(at).getTime() - start) / 3_600_000;
  const steps = events
    .filter((e) => e.kind in STEP_WORDS)
    .map((e) => ({ step: STEP_WORDS[e.kind], price: fmt(e.price), time_after_publication: durationWords(hoursAfter(e.occurred_at)) }));
  const total = row.closed_at ? durationWords(hoursAfter(row.closed_at)) : null;
  return {
    asset: `${asset.symbol} (${asset.name})`,
    direction: row.direction,
    timeframe: TIMEFRAME_WORDS[row.timeframe] ?? row.timeframe,
    levels: { entry: fmt(row.entry_price), stop: fmt(row.stop_loss), tp1: fmt(row.tp1), tp2: fmt(row.tp2), tp3: fmt(row.tp3) },
    what_happened_in_order: steps,
    final: row.status === 'stopped' ? 'stopped out' : row.status === 'expired' ? 'expired' : 'reached the last target',
    highest_target_reached: row.highest_tp ?? 0,
    result: formatR(Number(row.result_r ?? 0)),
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
