// How the new result numbers are written. Every percentage travels with its sample size and date range; none is shown alone.
export type ResultsRow = {
  dimension: 'all' | 'rule' | 'timeframe';
  key: string;
  n: number;
  date_from: string | null;
  date_to: string | null;
  first_target_count: number;
  first_target_rate: number | null;
  avg_r_rule: number | null;
  avg_r_final_exit: number | null;
  net_r_final_exit: number | null;
  wins_final_exit: number;
  losses_final_exit: number;
  profit_factor: number | null;
  no_losses: boolean | null;
  max_drawdown_r: number | null;
  short_record: boolean;
  cancelled_count: number;
  expired_count: number;
  never_entered_count: number;
};

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "+1.20R", "-0.35R", "0.00R". A missing number is a dash, never zero. */
export function formatR(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  const fixed = Math.abs(value).toFixed(2);
  if (Number(fixed) === 0) return '0.00R';
  return `${value > 0 ? '+' : '-'}${fixed}R`;
}

export function formatPercent(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '-' : `${value.toFixed(1)}%`;
}

/** Profit factor, or the plain words when there are no losses (never infinity). */
export function formatProfitFactor(row: Pick<ResultsRow, 'profit_factor' | 'no_losses'>, t: Translate): string {
  if (row.no_losses) return t('results.noLosses');
  return row.profit_factor === null ? '-' : row.profit_factor.toFixed(2);
}

/** "12 signals, 1 Nov 2026 to 7 Nov 2026". With nothing finished: the plain no-data line. */
export function sampleLine(row: Pick<ResultsRow, 'n' | 'date_from' | 'date_to'>, t: Translate): string {
  if (row.n === 0 || !row.date_from || !row.date_to) return t('results.sample.none');
  return t(row.n === 1 ? 'results.sample.one' : 'results.sample', { n: row.n, from: formatDay(row.date_from), to: formatDay(row.date_to) });
}

/** "1h" -> "1H", "4h" -> "4H", "1d" -> "1D": the way the rest of the app writes a timeframe. */
export function timeframeLabel(key: string): string {
  return key.replace(/^(\d+)([hd])$/, (_, n: string, unit: string) => n + unit.toUpperCase());
}
