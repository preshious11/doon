// The Bitcoin fear and greed index from Alternative.me, stored every three hours. Nothing here gives advice; it only copies the number,
// its label and the time it was updated. The app shows the credit next to the data.
export const SENTIMENT_KEY = 'crypto_fear_greed';
export const SENTIMENT_URL = 'https://api.alternative.me/fng/?limit=1';
export const REFRESH_HOURS = 3;

const LABELS = new Set(['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed']);

export type Sentiment = { value: number; label: string; observedAt: string };

/** Reads the answer of the index. Anything unexpected returns null, so a bad answer is never stored. */
export function parseFearGreed(json: unknown): Sentiment | null {
  const row = (json as { data?: unknown[] } | null)?.data?.[0] as { value?: unknown; value_classification?: unknown; timestamp?: unknown } | undefined;
  if (!row) return null;
  const value = Number(row.value);
  const seconds = Number(row.timestamp);
  const label = typeof row.value_classification === 'string' ? row.value_classification.trim() : '';
  if (!Number.isInteger(value) || value < 0 || value > 100) return null;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (!LABELS.has(label)) return null;
  return { value, label, observedAt: new Date(seconds * 1000).toISOString() };
}

/** True when nothing is stored yet or the last successful fetch is at least three hours old. */
export function needsRefresh(lastFetchedAt: string | null | undefined, now: Date, hours = REFRESH_HOURS): boolean {
  if (!lastFetchedAt) return true;
  const last = new Date(lastFetchedAt).getTime();
  return Number.isNaN(last) || now.getTime() - last >= hours * 3_600_000;
}

type Db = {
  from: (table: string) => {
    select: (columns: string) => { eq: (column: string, value: string) => { maybeSingle: () => PromiseLike<{ data: { fetched_at: string } | null; error: { message: string } | null }> } };
    upsert: (row: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
  };
};

export async function refreshSentiment(
  db: Db,
  fetchJson: (url: string) => Promise<unknown>,
  now = new Date(),
): Promise<{ status: 'stored' | 'fresh' | 'bad_answer' | 'failed'; reason?: string }> {
  const last = await db.from('market_context').select('fetched_at').eq('key', SENTIMENT_KEY).maybeSingle();
  if (!last.error && !needsRefresh(last.data?.fetched_at, now)) return { status: 'fresh' };
  let parsed: Sentiment | null;
  try {
    parsed = parseFearGreed(await fetchJson(SENTIMENT_URL));
  } catch (error) {
    // The old value stays; the app hides it once it is three days old.
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  if (!parsed) return { status: 'bad_answer' };
  const saved = await db.from('market_context').upsert({
    key: SENTIMENT_KEY,
    value: parsed.value,
    label: parsed.label,
    observed_at: parsed.observedAt,
    fetched_at: now.toISOString(),
    source: 'Alternative.me',
  });
  return saved.error ? { status: 'failed', reason: saved.error.message } : { status: 'stored' };
}
