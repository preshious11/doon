// How a closed signal's result is written: no space before the R and a real minus sign (3R, −1R, 2.98R).
export function formatR(r: number): string {
  const rounded = Math.round(Math.abs(r) * 100) / 100;
  return `${r < 0 && rounded !== 0 ? '−' : ''}${rounded}R`;
}

type Copy = (key: string, vars?: Record<string, string | number>) => string;

// Shown while no written close text has passed, or when none ever does. Built only from real numbers and not labelled as analysis:
// "Closed at target 2. Result: 2R."
// A stop or expiry after a target was reached is counted at that target, so the line says so and also gives what holding to the stop would have been (−1R).
export function plainResultLine(status: 'target' | 'stopped' | 'expired', highestTp: number | null | undefined, resultR: number, t: Copy): string {
  const result = formatR(resultR);
  const reached = highestTp && highestTp > 0 ? highestTp : 0;
  if (status === 'stopped' && reached > 0) return t('closed.line.stopped_after_target', { n: reached, result, held: formatR(-1) });
  if (status === 'expired' && reached > 0) return t('closed.line.expired_after_target', { n: reached, result });
  if (status === 'stopped') return t('closed.line.stopped', { result });
  if (status === 'expired') return t('closed.line.expired', { result });
  return t('closed.line.target', { n: highestTp && highestTp > 0 ? highestTp : 3, result });
}

// A generated close text is shown only after it has passed every check (status "ready"). Until then the plain result line is shown.
// A text for a signal that reached a target and then stopped or expired must say how the result was counted; older texts that do not are not shown.
export function visibleCloseText(text: string | null | undefined, status: string | null | undefined, signalStatus?: string | null, highestTp?: number | null): string | undefined {
  if (status !== 'ready' || !text) return undefined;
  if ((signalStatus === 'stopped' || signalStatus === 'expired') && (highestTp ?? 0) >= 1 && !/\bcount(?:s|ed)\b/i.test(text)) return undefined;
  return text;
}
