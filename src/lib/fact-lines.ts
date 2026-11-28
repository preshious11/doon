// What a signal shows under "Why this signal" until a written explanation has passed every check: a short list of lines built by code
// from the values that were measured. Every line states a measured value in plain words. There is no interpretation and nothing that
// sounds like analysis. The wording lives in app_copy (keys facts.*).
export type Facts = {
  direction?: string;
  timeframe?: string;
  rule?: string;
  levels?: { entry?: string; stop?: string; tp1?: string; tp2?: string; tp3?: string };
  distance_entry_to_stop?: string;
  atr14?: string | null;
  measured?: Record<string, string | null | undefined>;
};

type Copy = (key: string, vars?: Record<string, string | number>) => string;

export function factLines(facts: Facts | null | undefined, t: Copy): string[] {
  if (!facts) return [];
  const lines: string[] = [];
  const side = facts.direction === 'sell' ? 'sell' : 'buy';
  const m = facts.measured ?? {};
  const timeframe = facts.timeframe ?? '';
  if (facts.rule === 'ema_cross' || facts.rule === 'breakout') lines.push(t(`facts.rule.${facts.rule}.${side}`, { timeframe }));
  if (facts.rule === 'ema_cross' && m.ema20 && m.ema50) lines.push(t('facts.measured.ema', { ema20: m.ema20, ema50: m.ema50 }));
  if (facts.rule === 'breakout' && m.close) {
    const level = side === 'buy' ? m.prior_20_candle_high : m.prior_20_candle_low;
    if (level) lines.push(t(`facts.measured.breakout.${side}`, { close: m.close, level }));
  }
  if (m.close_vs_ema50 && m.ema50_direction) lines.push(t('facts.trend', { vs: m.close_vs_ema50, slope: m.ema50_direction }));
  const l = facts.levels;
  if (l?.entry && l.stop) lines.push(t('facts.levels.entryStop', { entry: l.entry, stop: l.stop }));
  if (l?.tp1 && l.tp2 && l.tp3) lines.push(t('facts.levels.targets', { tp1: l.tp1, tp2: l.tp2, tp3: l.tp3 }));
  if (facts.distance_entry_to_stop) lines.push(t('facts.distance', { distance: facts.distance_entry_to_stop }));
  if (facts.atr14) lines.push(t('facts.atr', { atr: facts.atr14 }));
  return lines;
}

export type ExplanationInput = { status: 'none' | 'pending' | 'ready' | 'gave_up'; text?: string; facts?: unknown } | undefined;
export type ExplanationOutput = { text?: string; lines: string[]; caption?: string };

// A written text is shown only when it is ready. Otherwise the measured facts are shown, with a caption while a text is still being
// prepared. Once the text passes, the lines and the caption are gone; after 24 hours without a text the caption is gone too.
export function explanationView(data: ExplanationInput, t: Copy): ExplanationOutput {
  if (!data || data.status === 'none') return { lines: [] };
  if (data.status === 'ready' && data.text) return { text: data.text, lines: [] };
  const lines = factLines(data.facts as Facts | undefined, t);
  return { lines, caption: data.status === 'pending' && lines.length > 0 ? t('facts.caption.pending') : undefined };
}
