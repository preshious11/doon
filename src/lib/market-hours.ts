// Whether a market is closed right now, used only to word empty states. The rule says "closed" only when it is certain:
//   * crypto never closes;
//   * forex, indices and commodities are closed at the weekend (Friday 22:00 UTC to Sunday 22:00 UTC);
//   * US stocks are open Monday to Friday 9:30 to 16:00 New York time.
// Public holidays are not known here, so on a holiday the app says nothing about the market being closed.
import type { MarketKind } from '@/data/types';

const MINUTE = 60_000;

/** Whether New York is on daylight saving time: from the second Sunday of March to the first Sunday of November. */
function newYorkOnDaylightSaving(date: Date): boolean {
  const year = date.getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + (n - 1) * 7;
  };
  // Changes happen at 2:00 local time: 07:00 UTC in March (still winter time), 06:00 UTC in November (still summer time).
  const start = Date.UTC(year, 2, nthSunday(2, 2), 7);
  const end = Date.UTC(year, 10, nthSunday(10, 1), 6);
  return date.getTime() >= start && date.getTime() < end;
}

function weekendClosed(date: Date): boolean {
  const day = date.getUTCDay();
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  if (day === 6) return true;
  if (day === 5) return minutes >= 22 * 60;
  if (day === 0) return minutes < 22 * 60;
  return false;
}

function usStocksClosed(date: Date): boolean {
  const offset = newYorkOnDaylightSaving(date) ? -4 : -5;
  const local = new Date(date.getTime() + offset * 60 * MINUTE);
  const day = local.getUTCDay();
  if (day === 0 || day === 6) return true;
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return minutes < 9 * 60 + 30 || minutes >= 16 * 60;
}

export function marketIsClosed(kind: MarketKind, date: Date): boolean {
  switch (kind) {
    case 'crypto':
      return false;
    case 'stocks':
      return usStocksClosed(date);
    default:
      return weekendClosed(date);
  }
}

/** True only when the person follows at least one market and every one of them is closed. */
export function allMarketsClosed(kinds: readonly MarketKind[], date: Date): boolean {
  return kinds.length > 0 && kinds.every((kind) => marketIsClosed(kind, date));
}
