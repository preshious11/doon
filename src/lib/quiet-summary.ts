// The plain lines shown under an empty state: what the rules checked and found in the last 24 hours, and why setups were turned down.
// The database answers with counts and category ids only; every word here comes from app_copy.
export type QuietSummary = {
  assets_checked: number;
  timeframes_checked: number;
  setups_found: number;
  turned_down: number;
  reasons: { category: string; count: number }[];
  next_check_at: string;
};

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const CATEGORIES = new Set(['too_close', 'recent', 'limit', 'late', 'closed', 'quality']);

function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Two or three short lines. An answer that cannot be trusted (missing or negative counts) gives no lines at all. */
export function quietLines(summary: QuietSummary | null | undefined, t: Translate): string[] {
  if (!summary) return [];
  const { assets_checked: assets, timeframes_checked: frames, setups_found: found, turned_down: down } = summary;
  if (![assets, frames, found, down].every((n) => Number.isInteger(n) && n >= 0)) return [];
  if (assets === 0) return [];

  const lines = [t('quiet.checked', { assets: t(assets === 1 ? 'quiet.assets.one' : 'quiet.assets', { n: assets }), timeframes: t(frames === 1 ? 'quiet.frames.one' : 'quiet.frames', { n: frames }) })];
  if (found === 0) {
    lines.push(t('quiet.none'));
  } else {
    const top = [...(summary.reasons ?? [])].filter((r) => CATEGORIES.has(r.category) && r.count > 0).sort((a, b) => b.count - a.count)[0];
    lines.push(down > 0 && top ? t('quiet.found.reason', { found, down, reason: t(`quiet.reason.${top.category}`) }) : t('quiet.found', { found, down }));
  }
  if (summary.next_check_at && !Number.isNaN(new Date(summary.next_check_at).getTime())) lines.push(t('quiet.next', { time: clock(summary.next_check_at) }));
  return lines;
}
