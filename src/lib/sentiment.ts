// The Bitcoin sentiment card: when it is shown and what its label is called. No advice, no signal wording.
export const SENTIMENT_KEY = 'crypto_fear_greed';
export const HIDE_AFTER_DAYS = 3;
export const SENTIMENT_CREDIT_URL = 'https://alternative.me/crypto/fear-and-greed-index/';

export type SentimentRow = { value: number; label: string; observed_at: string };

const LABEL_KEYS: Record<string, string> = {
  'Extreme Fear': 'sentiment.label.extremeFear',
  Fear: 'sentiment.label.fear',
  Neutral: 'sentiment.label.neutral',
  Greed: 'sentiment.label.greed',
  'Extreme Greed': 'sentiment.label.extremeGreed',
};

/** The card is shown only for a value that is between 0 and 100, has a readable time, and is at most three days old. */
export function sentimentVisible(row: SentimentRow | null | undefined, now: Date): boolean {
  if (!row) return false;
  const value = Number(row.value);
  const observed = new Date(row.observed_at).getTime();
  if (!Number.isFinite(value) || value < 0 || value > 100 || Number.isNaN(observed)) return false;
  const age = now.getTime() - observed;
  return age >= 0 ? age <= HIDE_AFTER_DAYS * 86_400_000 : false;
}

/** The copy key for a label from the source, or null for one we do not know. */
export function sentimentLabelKey(label: string): string | null {
  return LABEL_KEYS[label] ?? null;
}

/** Only people who chose the crypto market see it: the index covers Bitcoin only. */
export function sentimentForMarkets(markets: readonly string[]): boolean {
  return markets.includes('crypto');
}
