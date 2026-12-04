// How long a new signal can still be entered. A signal is made from a candle that has just closed; the entry price is that candle's close, so the longer
// it waits the further the price may have moved. Two bars of the signal's own timeframe: 1h signals 2 hours, 4h signals 8 hours, 1d signals 2 days.
export const ENTRY_VALID_BARS = 2;

const HOURS: Record<string, number> = { '15m': 0.25, '1h': 1, '4h': 4, '1d': 24 };

/** The moment after which a signal that has not been entered is no longer valid to enter, or null for an unknown timeframe. */
export function entryValidUntil(publishedAt: string, timeframe: string): Date | null {
  const hours = HOURS[timeframe];
  const start = new Date(publishedAt).getTime();
  if (!hours || Number.isNaN(start)) return null;
  return new Date(start + hours * ENTRY_VALID_BARS * 3600_000);
}

export function entryExpired(publishedAt: string, timeframe: string, now: number = Date.now()): boolean {
  const until = entryValidUntil(publishedAt, timeframe);
  return until !== null && now > until.getTime();
}
