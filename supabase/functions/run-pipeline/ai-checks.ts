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
  // The number must follow the name inside the same clause: no comma, semicolon or other level word in between.
  const gap = String.raw`(?:(?!\b(?:entry|stop|target|tp)\b)[^.\d,;]){0,40}`;
  const number = String.raw`(\d[\d,]*(?:\.\d+)?)`;
  const ask = (name: string, words: string) => ({ name, pattern: new RegExp(String.raw`\b(?:` + words + ')' + gap + number, 'i') });
  const asks: { name: string; pattern: RegExp }[] = [
    ask('entry', 'entry(?: price| level| point)?'),
    ask('stop', 'stop(?: loss| level)?'),
    ask('tp1', 'first target|target 1|tp ?1'),
    ask('tp2', 'second target|target 2|tp ?2'),
    ask('tp3', 'third target|final target|last target|target 3|tp ?3'),
  ];
  for (const item of asks) {
    const match = text.match(item.pattern);
    if (!match) continue;
    const said = asNumber(match[1]);
    const mine = values[item.name];
    if (mine === undefined || said === mine) continue;
    const other = Object.entries(values).find(([name, v]) => name !== item.name && v === said);
    if (other) return `says the ${item.name} is ${match[1]}, which is the ${other[0]} level`;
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

/** Forward-looking or interpretive claims. A text describes what the chart did and where the idea fails; it never says what may follow. */
const FORWARD_LOOKING: RegExp[] = [
  /\bmomentum\b/i,
  /\bpotential\b/i,
  /\bmay be (?:shifting|turning|changing|starting)\b/i,
  /\b(?:may|might|could|can) (?:signal|indicate|suggest|point to|lead to|mean|shift|reverse|continue|turn)\b/i,
  /\b(?:a|the) sign (?:that|of)\b/i,
  /\btraders (?:often |usually |typically )?(?:watch|see|read|treat|view|take|look)\b/i,
  /\btaking control\b/i,
  /\b(?:likely|unlikely|expected to|about to|poised|bullish|bearish)\b/i,
  /\b(?:reversal|trend change|change in trend)\b/i,
];

export function forwardLooking(text: string): string | null {
  for (const pattern of FORWARD_LOOKING) {
    const found = text.match(pattern);
    if (found) return `forward-looking wording: "${found[0]}"`;
  }
  return null;
}

const INDICATOR_OPENING = /^\s*(?:the\s+)?(?:ema\b|exponential moving average|moving average|atr\b|average true range|rsi\b|macd\b)/i;

const firstWords = (text: string, n: number) =>
  text.toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, n).join(' ');

/** The opening must not be an indicator name and must not repeat how a recent text for the same rule began. */
export function openingProblem(text: string, recentTexts: string[] = []): string | null {
  if (INDICATOR_OPENING.test(text)) return 'starts with an indicator name';
  const mine = firstWords(text, 3);
  if (mine && recentTexts.some((t) => firstWords(t, 3) === mine)) return 'starts the same way as a recent text';
  return null;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** At least one concrete detail from this signal's facts: the asset, the stop size in percent, or the risk to reward. */
export function usesConcreteDetail(text: string, facts: Facts): string | null {
  const asset = String(facts.asset ?? '').split(' (')[0];
  const base = asset.split('/')[0];
  const lower = text.toLowerCase();
  if (asset && lower.includes(asset.toLowerCase())) return null;
  if (base && base.length >= 3 && new RegExp(`\\b${escapeRegex(base.toLowerCase())}\\b`).test(lower)) return null;
  const derived = facts.derived as { stop_distance_percent?: string } | undefined;
  if (derived?.stop_distance_percent && text.includes(`${derived.stop_distance_percent}%`)) return null;
  const rr = facts.reward_to_risk as Record<string, string> | undefined;
  if (rr && Object.values(rr).some((v) => new RegExp(`\\b${v.replace('.', '\\.')}\\s?(?:R\\b|times|to 1|:1)`).test(text))) return null;
  return 'uses no detail from this signal (the asset, the stop size in percent or the risk to reward)';
}

/** The asset name may start at most one close text in five. */
export function assetOpeningProblem(text: string, asset: string, recentTexts: string[]): string | null {
  const symbol = asset.split(' (')[0].toLowerCase();
  const base = symbol.split('/')[0];
  const startsWithAsset = (t: string) => {
    const head = t.trim().toLowerCase();
    return head.startsWith(symbol) || new RegExp(`^${escapeRegex(base)}\\b`).test(head);
  };
  if (!startsWithAsset(text)) return null;
  const lastFour = recentTexts.slice(0, 4);
  return lastFour.some(startsWithAsset) ? 'starts with the asset name, and one of the last four texts did' : null;
}

export function explanationShape(text: string): string | null {
  const count = sentenceCount(text);
  if (count < 2) return 'fewer than 2 sentences';
  if (count > 4) return 'more than 4 sentences';
  if (/\bposition\b/i.test(text)) return 'uses the word "position"';
  return null;
}
