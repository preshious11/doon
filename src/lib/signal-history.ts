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
const KNOWN = new Set(['published', 'entry_reached', 'tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired', 'cancelled', 'manual_closed', 'levels_changed']);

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
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime() || a.id.localeCompare(b.id))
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
