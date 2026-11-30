// Checks run on every generated text before it is saved. No Deno or network code here, so it can be tested on its own.
// A text that fails any check is thrown away and the plain rule text is used instead.

import { assetOpeningProblem, closeStyleProblem, explanationShape, forwardLooking, hypotheticalWording, matchesFacts, openingProblem, usesConcreteDetail } from './ai-checks.ts';
import { closeTextProblem } from './ai-close-checks.ts';

export const BANNED_PHRASES = [
  "it's important to note",
  'in conclusion',
  'delve',
  'leverage',
  'navigate',
  'landscape',
  'robust',
  'dynamic',
  'buckle up',
  'stay tuned',
  'you should',
  'guarantee',
  'risk-free',
  'will reach',
  'will hit',
  'sure thing',
];

const NUMBER_IN_TEXT = /(?<![A-Za-z0-9.])\d[\d,]*(?:\.\d+)?(?![A-Za-z])/g;
const NUMBER_ANYWHERE = /\d[\d,]*(?:\.\d+)?/g;

function toNumber(token: string): number {
  return Number(token.replace(/,/g, ''));
}

/** Numbers written in a text. A digit glued to letters (TP1, EMA50, 1H) is a label, not a figure, and is not counted. */
export function numbersIn(text: string): number[] {
  return (text.match(NUMBER_IN_TEXT) ?? []).map(toNumber).filter((n) => Number.isFinite(n));
}

/** Every number that appears anywhere in the facts, including inside labels like TP1 or 1-hour. */
export function numbersInFacts(facts: unknown): Set<string> {
  const out = new Set<string>();
  for (const token of JSON.stringify(facts).match(NUMBER_ANYWHERE) ?? []) {
    const n = toNumber(token);
    if (Number.isFinite(n)) out.add(n.toPrecision(10));
  }
  // A number written in words inside the facts ("about two hours") may be repeated in words.
  for (const match of JSON.stringify(facts).toLowerCase().matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty|hundred)\b/g)) {
    out.add(NUMBER_WORDS[match[1]].toPrecision(10));
  }
  return out;
}

// Numbers spelled out in words count too ("twenty candles", "nearly two hours"). A spelled number must also be a number in the facts.
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100,
};

export function numberWordsIn(text: string): number[] {
  const found: number[] = [];
  for (const match of text.toLowerCase().matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty|hundred)\b/g)) {
    found.push(NUMBER_WORDS[match[1]]);
  }
  return found;
}

export function numbersAllowed(text: string, facts: unknown): { ok: boolean; unknown: number[] } {
  const allowed = numbersInFacts(facts);
  const unknown = [...numbersIn(text), ...numberWordsIn(text)].filter((n) => !allowed.has(n.toPrecision(10)));
  return { ok: unknown.length === 0, unknown };
}

export type TextCheck = { ok: true; text: string } | { ok: false; reason: string };

// A candidate has not traded yet: it must not describe a result.
const OUTCOME_WORDS = /\b(gain|gained|profit|profits|loss|losses|lost|result(?:ed|ing)? in|reached the (?:first|second|third|last) target|hit the (?:first|second|third|last) target|stopped out|expired)\b/i;

// 'explanation' is the "why this signal" note ('candidate' is the older name for it); 'close' is the "how it closed" note.
export function checkGeneratedText(
  raw: string,
  facts: unknown,
  kind: 'explanation' | 'candidate' | 'close' = 'explanation',
  context: { recentTexts?: string[] } = {},
): TextCheck {
  const text = raw
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 60) return { ok: false, reason: 'too short' };
  if (text.length > 650) return { ok: false, reason: 'too long' };
  if (/!/.test(text)) return { ok: false, reason: 'exclamation mark' };
  if (/\p{Extended_Pictographic}/u.test(text)) return { ok: false, reason: 'emoji' };
  if (/[*#`]|^\s*[-•]\s/m.test(text)) return { ok: false, reason: 'markdown or list' };
  const lower = text.toLowerCase().replace(/’/g, "'");
  const banned = BANNED_PHRASES.find((phrase) => lower.includes(phrase));
  if (banned) return { ok: false, reason: `banned phrase: ${banned}` };
  if (kind !== 'close' && OUTCOME_WORDS.test(text)) return { ok: false, reason: 'describes a result for a signal that has not traded' };
  const hypothetical = hypotheticalWording(text);
  if (hypothetical) return { ok: false, reason: hypothetical };
  const mismatch = matchesFacts(text, facts as Parameters<typeof matchesFacts>[1]);
  if (mismatch) return { ok: false, reason: mismatch };
  if (kind === 'close') {
    const closeProblem =
      closeTextProblem(text, facts) ??
      closeStyleProblem(text, context.recentTexts) ??
      assetOpeningProblem(text, String((facts as { asset?: string })?.asset ?? ''), context.recentTexts ?? []);
    if (closeProblem) return { ok: false, reason: closeProblem };
  } else {
    const shape = explanationShape(text);
    if (shape) return { ok: false, reason: shape };
    const forward = forwardLooking(text);
    if (forward) return { ok: false, reason: forward };
    const opening = openingProblem(text, context.recentTexts);
    if (opening) return { ok: false, reason: opening };
    const detail = usesConcreteDetail(text, facts as Parameters<typeof usesConcreteDetail>[1]);
    if (detail) return { ok: false, reason: detail };
  }
  const numbers = numbersAllowed(text, facts);
  if (!numbers.ok) return { ok: false, reason: `number not in the facts: ${numbers.unknown.join(', ')}` };
  return { ok: true, text };
}
