// Turns the rows of the signal_history view into the lines shown on the signal detail screen: oldest first, plain words from app_copy.
export type HistoryRow = {
  id: string;
  signal_id: string;
  kind: string;
  occurred_at: string;
  change: Record<string, { from: string | number | null; to: string | number | null }> | null;
};

export type HistoryLine = { id: string; label: string; detail?: string; when: string };

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KNOWN = new Set(['published', 'entry_reached', 'tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired', 'cancelled', 'manual_closed', 'result_corrected', 'levels_changed']);
// Events that happen at the same moment are listed in the order they happen: a target before the next target, then how it ended.
const ORDER: Record<string, number> = { published: 0, entry_reached: 1, tp1_hit: 2, tp2_hit: 3, tp3_hit: 4, stopped: 5, expired: 5, cancelled: 5, manual_closed: 5, result_corrected: 6, levels_changed: 7 };

/** "28 Nov, 14:05" in the phone's own time zone. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

const trim = (v: string | number | null): string => (v === null ? '-' : String(Number(v)));

export function historyLines(rows: readonly HistoryRow[], t: Translate): HistoryLine[] {
  return [...rows]
    .filter((row) => KNOWN.has(row.kind))
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime() || (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9) || a.id.localeCompare(b.id))
    .map((row) => {
      const detail =
        row.kind === 'levels_changed' && row.change
          ? Object.entries(row.change)
              .filter(([, v]) => v !== null && typeof v === 'object')
              .map(([level, v]) => t('history.change', { level: t(`history.level.${level}`), from: trim(v.from), to: trim(v.to) }))
              .join('. ')
          : undefined;
      return { id: row.id, label: t(`history.kind.${row.kind}`), detail, when: formatWhen(row.occurred_at) };
    });
}
