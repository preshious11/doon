import { supabase } from '@/lib/supabase';

// One row of the results_strict view: the headline columns and the figures held to the final exit, for a period, a market and a window
// ('full' history or 'since_gates', which starts when the quality checks went live).
export type StrictRow = {
  period: '7d' | '30d' | 'all';
  win: 'full' | 'since_gates';
  asset_class: string;
  closed_count: number;
  wins: number;
  losses: number;
  expired_count: number;
  win_rate: number | null;
  net_r: number | null;
  avg_r: number | null;
  strict_n: number;
  date_from: string | null;
  date_to: string | null;
  net_r_final_exit: number | null;
  avg_r_final_exit: number | null;
  profit_factor: number | null;
  no_losses: boolean | null;
  wins_final_exit: number;
  losses_final_exit: number;
  max_drawdown_r: number | null;
  short_record: boolean;
  closed_from: string | null;
  closed_to: string | null;
};

const NUMBERS: (keyof StrictRow)[] = ['win_rate', 'net_r', 'avg_r', 'net_r_final_exit', 'avg_r_final_exit', 'profit_factor', 'max_drawdown_r'];

/** The view returns numerics as text; turn them into numbers once, here. */
export function parseStrictRows(raw: unknown): StrictRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const out = { ...(row as Record<string, unknown>) };
    for (const key of NUMBERS) {
      const value = out[key];
      out[key] = value === null || value === undefined ? null : Number(value);
    }
    return out as StrictRow;
  });
}

export async function loadStrictRows(): Promise<StrictRow[]> {
  const { data, error } = await supabase.from('results_strict').select('*');
  if (error) throw new Error(error.message);
  return parseStrictRows(data);
}

export function pickStrictRow(rows: StrictRow[], period: StrictRow['period'], win: StrictRow['win'], assetClass: string): StrictRow | undefined {
  return rows.find((row) => row.period === period && row.win === win && row.asset_class === assetClass);
}

// The live record since the quality checks: every market and every signal, not only the person's own. From the live_record view.
export type LiveRecord = {
  target: number;
  closed_count: number;
  date_from: string | null;
  date_to: string | null;
  net_r_final_exit: number | null;
  avg_r_final_exit: number | null;
  profit_factor: number | null;
  no_losses: boolean | null;
  max_drawdown_r: number | null;
};

export async function loadLiveRecord(): Promise<LiveRecord | null> {
  const { data, error } = await supabase.from('live_record').select('*').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    target: Number(row.target ?? 100),
    closed_count: Number(row.closed_count ?? 0),
    date_from: (row.date_from as string | null) ?? null,
    date_to: (row.date_to as string | null) ?? null,
    net_r_final_exit: num(row.net_r_final_exit),
    avg_r_final_exit: num(row.avg_r_final_exit),
    profit_factor: num(row.profit_factor),
    no_losses: (row.no_losses as boolean | null) ?? null,
    max_drawdown_r: num(row.max_drawdown_r),
  };
}
