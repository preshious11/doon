// Extra checks for the text that says how a signal closed. Pure code, no Deno or network, so it can be tested on its own.
// A close text describes what happened up to the close and nothing after it, and uses only levels that exist in the facts.

// Statements about the price after the signal closed.
const AFTER_CLOSE =
  /\b(since then|has since|have since|since it closed|since closing|after (?:it|the signal|the trade) closed|after the close|afterwards|went on to|is now (?:above|below|trading|at)|now trades|now trading|currently|at present|as of now|right now|today|at the time of writing)\b/i;

// Kinds of level the facts do not contain (a signal has an entry, a stop and three targets, nothing else).
const UNKNOWN_LEVEL_WORDS =
  /\b(support|resistance|pivot|fibonacci|fib|breakeven|break-even|trailing stop|moving average|supply zone|demand zone)\b/i;

const EXTRA_TARGET = /\b(?:tp|target)\s?([4-9])\b|\b(?:fourth|fifth|sixth)\s+(?:target|take.profit|level)\b/i;

const ORDINAL_VALUE: Record<string, number> = { first: 1, second: 2, third: 3 };
const TARGET_CLAIM = /\b(first|second|third)\b(?:,? (?:first|second|third|and))*[ ,a-z]{0,12}\btargets?\b/g;
const REACH_WORDS = /\b(hit|reached|reach|touched|moved up to|took)\b/i;

/** Returns the reason a close text must not be used, or null when it is fine. */
export function closeTextProblem(text: string, facts: unknown): string | null {
  const after = text.match(AFTER_CLOSE);
  if (after) return `states something about after the close: "${after[0]}"`;
  const unknownWord = text.match(UNKNOWN_LEVEL_WORDS);
  if (unknownWord) return `names a level that is not in the facts: "${unknownWord[0]}"`;
  const extraTarget = text.match(EXTRA_TARGET);
  if (extraTarget) return `names a target that does not exist: "${extraTarget[0]}"`;
  const highest = Number((facts as { highest_target_reached?: number } | null)?.highest_target_reached ?? 0);
  for (const match of text.toLowerCase().matchAll(TARGET_CLAIM)) {
    const named = Object.keys(ORDINAL_VALUE).filter((word) => match[0].includes(word)).map((word) => ORDINAL_VALUE[word]);
    const top = Math.max(0, ...named);
    if (top > highest && REACH_WORDS.test(text)) return `says target ${top} was reached but the last one reached was ${highest}`;
  }
  const final = (facts as { final?: string } | null)?.final;
  // A signal that reached a target and then went to the stop or expired is a mixed sequence. The text must say how the result was counted.
  if (highest >= 1 && (final === 'stopped out' || final === 'expired') && !/\bcount(?:s|ed)\b/i.test(text)) {
    return 'a target was reached before the stop or expiry, so the text must say how the result was counted';
  }
  if (/\bexpired at\b/i.test(text)) return 'says "expired at" a price; say what the price was when the time ran out';
  return null;
}
