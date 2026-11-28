// More checks for generated text, on top of ai-safety.ts. Pure code, no Deno or network, so it can be tested on its own.
// A text that fails any check is never shown; the signal shows its measured facts (or a plain result line) instead.

type Facts = {
  direction?: string;
  timeframe?: string;
  levels?: { entry?: string; stop?: string; tp1?: string; tp2?: string; tp3?: string };
  mentionable?: string[];
  [key: string]: unknown;
};

/** Wording that talks about something that did not happen. */
const HYPOTHETICAL = /\b(?:would|could|might|may|should)\s+(?:have|had)\b|\bif (?:the )?price had\b|\b(?:would|could)'ve\b/i;

const TIMEFRAME_SYNONYMS: Record<string, string[]> = {
  '15-minute': ['15-minute'],
  '1-hour': ['1-hour', 'hourly'],
  '4-hour': ['4-hour'],
  daily: ['daily'],
};
const TIMEFRAME_MENTION = /\b(15-minute|1-hour|4-hour|daily|hourly|weekly|monthly)\b/gi;

// Terms the facts must contain before a text may use them. Each is allowed only when it is listed in facts.mentionable.
const GUARDED_TERMS: { name: string; pattern: RegExp }[] = [
  { name: 'RSI', pattern: /\brsi\b|relative strength/i },
  { name: 'MACD', pattern: /\bmacd\b/i },
  { name: 'Bollinger', pattern: /\bbollinger\b/i },
  { name: 'stochastic', pattern: /\bstochastic\b/i },
  { name: 'Ichimoku', pattern: /\bichimoku\b/i },
  { name: 'Fibonacci', pattern: /\bfibonacci\b|\bfib\b/i },
  { name: 'support', pattern: /\bsupport\b/i },
  { name: 'resistance', pattern: /\bresistance\b/i },
  { name: 'volume', pattern: /\bvolume\b/i },
  { name: 'pivot', pattern: /\bpivot\b/i },
  { name: 'trendline', pattern: /\btrend ?line\b/i },
  { name: 'divergence', pattern: /\bdivergence\b/i },
  { name: 'candlestick', pattern: /\bcandlestick\b|\bdoji\b|\bhammer\b|\bengulfing\b|\bpin bar\b|\bshooting star\b/i },
  { name: 'chart pattern', pattern: /\bhead and shoulders\b|\btriangle\b|\bwedge\b|\bdouble (?:top|bottom)\b|\bchannel\b|\bflag pattern\b/i },
  { name: 'news', pattern: /\bnews\b|\bearnings\b|\bannouncement\b/i },
  { name: 'EMA', pattern: /\bema\b|\bexponential moving average\b|\bmoving average\b|\bsma\b/i },
  { name: 'ATR', pattern: /\batr\b|\baverage true range\b/i },
];

function mentionable(facts: Facts): string {
  return (facts.mentionable ?? []).join(' | ').toLowerCase();
}

export function allowedInFacts(term: string, facts: Facts): boolean {
  const list = mentionable(facts);
  switch (term) {
    case 'EMA':
      return /ema|moving average|average/.test(list);
    case 'ATR':
      return /atr/.test(list);
    default:
      return list.includes(term.toLowerCase());
  }
}

export function sentenceCount(text: string): number {
  return text.split(/(?<=[.?!])\s+(?=[A-Z0-9“"(−-])/).filter((s) => s.trim().length > 0).length;
}

function asNumber(token: string): number {
  return Number(token.replace(/,/g, ''));
}

/** The first number after a word like "entry" or "stop", if it is another of the signal's levels, the text has swapped them. */
function swappedLevel(text: string, facts: Facts): string | null {
  const levels = facts.levels;
  if (!levels) return null;
  const values: Record<string, number> = {};
  for (const [name, v] of Object.entries(levels)) if (v !== undefined && v !== null) values[name] = Number(v);
  const asks: { name: string; pattern: RegExp }[] = [
    { name: 'entry', pattern: /\bentry(?: price| level| point)?[^.\d]{0,40}(\d[\d,]*(?:\.\d+)?)/i },
    { name: 'stop', pattern: /\bstop(?: loss| level)?[^.\d]{0,40}(\d[\d,]*(?:\.\d+)?)/i },
    { name: 'tp1', pattern: /\b(?:first target|target 1|tp ?1)[^.\d]{0,30}(\d[\d,]*(?:\.\d+)?)/i },
    { name: 'tp2', pattern: /\b(?:second target|target 2|tp ?2)[^.\d]{0,30}(\d[\d,]*(?:\.\d+)?)/i },
    { name: 'tp3', pattern: /\b(?:third target|final target|last target|target 3|tp ?3)[^.\d]{0,30}(\d[\d,]*(?:\.\d+)?)/i },
  ];
  for (const ask of asks) {
    const match = text.match(ask.pattern);
    if (!match) continue;
    const said = asNumber(match[1]);
    const mine = values[ask.name];
    if (mine === undefined || said === mine) continue;
    const other = Object.entries(values).find(([name, v]) => name !== ask.name && v === said);
    if (other) return `says the ${ask.name} is ${match[1]}, which is the ${other[0]} level`;
  }
  return null;
}

export type ExplanationKind = 'explanation' | 'close';

/** Direction, timeframe, levels and indicators must match the facts. Returns the reason to reject, or null. */
export function matchesFacts(text: string, facts: Facts): string | null {
  const direction = String(facts.direction ?? '').toLowerCase();
  if (direction === 'buy' && /\b(?:sell|selling|short|shorting)\b/i.test(text)) return 'direction does not match: the signal is a buy';
  if (direction === 'sell' && /\b(?:buy|buying|long)\b/i.test(text)) return 'direction does not match: the signal is a sell';

  const timeframe = String(facts.timeframe ?? '');
  const allowed = TIMEFRAME_SYNONYMS[timeframe];
  if (allowed) {
    for (const mention of text.matchAll(TIMEFRAME_MENTION)) {
      if (!allowed.includes(mention[1].toLowerCase())) return `timeframe does not match: says ${mention[1]}, the signal is ${timeframe}`;
    }
  }

  const swapped = swappedLevel(text, facts);
  if (swapped) return `level does not match: ${swapped}`;

  for (const term of GUARDED_TERMS) {
    const found = text.match(term.pattern);
    if (found && !allowedInFacts(term.name, facts)) return `mentions something that is not in the facts: "${found[0]}"`;
  }
  return null;
}

export function hypotheticalWording(text: string): string | null {
  const found = text.match(HYPOTHETICAL);
  return found ? `hypothetical wording: "${found[0]}"` : null;
}

/** Style rules for the text that says how a signal closed. */
export function closeStyleProblem(text: string, recentTexts: string[] = []): string | null {
  if (/\d\s+R\b/.test(text)) return 'writes the result with a space before R (use 3R)';
  if (/(?:^|[\s(])[-‐‑‒–]\s?\d+(?:\.\d+)?\s?R\b/.test(text)) return 'writes a negative result with a hyphen (use a real minus sign: −1R)';
  if (/\bposition\b/i.test(text)) return 'uses the word "position"';
  const startsWithPrice = /^\s*the price\b/i.test(text);
  if (startsWithPrice && recentTexts.some((t) => /^\s*the price\b/i.test(t))) return 'starts with "The price" like a recent text';
  return null;
}

export function explanationShape(text: string): string | null {
  const count = sentenceCount(text);
  if (count < 2) return 'fewer than 2 sentences';
  if (count > 4) return 'more than 4 sentences';
  if (/\bposition\b/i.test(text)) return 'uses the word "position"';
  return null;
}
