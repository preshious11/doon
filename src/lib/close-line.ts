// How a closed signal's result is written: no space before the R and a real minus sign (3R, −1R, 2.98R).
export function formatR(r: number): string {
  const rounded = Math.round(Math.abs(r) * 100) / 100;
  return `${r < 0 && rounded !== 0 ? '−' : ''}${rounded}R`;
}

type Copy = (key: string, vars?: Record<string, string | number>) => string;

// Shown while no written close text has passed, or when none ever does. Built only from real numbers and not labelled as analysis:
// "Closed at target 2. Result: 2R."
export function plainResultLine(status: 'target' | 'stopped' | 'expired', highestTp: number | null | undefined, resultR: number, t: Copy): string {
  const result = formatR(resultR);
  if (status === 'stopped') return t('closed.line.stopped', { result });
  if (status === 'expired') return t('closed.line.expired', { result });
  return t('closed.line.target', { n: highestTp && highestTp > 0 ? highestTp : 3, result });
}

// A generated close text is shown only after it has passed every check (status "ready"). Until then the plain result line is shown.
export function visibleCloseText(text: string | null | undefined, status: string | null | undefined): string | undefined {
  if (status !== 'ready') return undefined;
  return text ? text : undefined;
}
