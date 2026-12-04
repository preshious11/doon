// The trade journal: what the screens read, and how a person's own result is typed.
export type JournalRow = {
  id: string;
  signal_id: string;
  note: string;
  user_result_r: number | null;
  created_at: string;
  symbol: string;
  asset_class: string;
  direction: 'buy' | 'sell';
  timeframe: string;
  entry_price: number;
  stop_loss: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
  status: string;
  closed_at: string | null;
  is_closed: boolean;
  outcome_r: number | null;
};

export type JournalSummary = {
  trades: number;
  closed: number;
  total_r: number | null;
  first_target_count: number;
  first_target_rate: number | null;
  date_from: string | null;
  date_to: string | null;
  short_record: boolean;
  final_exit_total_r: number | null;
  final_exit_n: number;
};

export const MAX_NOTE = 1000;
export const MAX_RESULT_R = 1000;

/** A person's own result in R: "-0.4", "1,5", "2". An empty box means no result yet (null); anything else that is not a number is refused. */
export function parseResult(text: string): { ok: true; value: number | null } | { ok: false } {
  let s = text.trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return { ok: true, value: null };
  if (s.endsWith('R') || s.endsWith('r')) s = s.slice(0, -1);
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { ok: false };
  const value = Number(s);
  if (!Number.isFinite(value) || Math.abs(value) > MAX_RESULT_R) return { ok: false };
  return { ok: true, value: Math.round(value * 100) / 100 };
}
