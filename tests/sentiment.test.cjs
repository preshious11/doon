const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const s = load('supabase/functions/run-pipeline/sentiment.ts', {});
const good = { name: 'Fear and Greed Index', data: [{ value: '27', value_classification: 'Fear', timestamp: '1785000000', time_until_update: '3600' }], metadata: { error: null } };

test('a normal answer is read: value, label and the time it was updated', () => {
  const r = { ...s.parseFearGreed(good) };
  assert.equal(r.value, 27);
  assert.equal(r.label, 'Fear');
  assert.equal(r.observedAt, new Date(1785000000 * 1000).toISOString());
});

test('bad answers are never stored: missing data, out-of-range value, unknown label, no time, not an object', () => {
  const bads = [
    null,
    {},
    { data: [] },
    { data: [{ value: '120', value_classification: 'Greed', timestamp: '1' }] },
    { data: [{ value: '-1', value_classification: 'Fear', timestamp: '1' }] },
    { data: [{ value: '50', value_classification: 'Buy now', timestamp: '1' }] },
    { data: [{ value: '50', value_classification: 'Neutral' }] },
    { data: [{ value: 'abc', value_classification: 'Neutral', timestamp: '1' }] },
    'text',
  ];
  for (const bad of bads) assert.equal(s.parseFearGreed(bad), null, JSON.stringify(bad));
});

test('the job runs every three hours: not before, and at once when nothing is stored', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  assert.equal(s.needsRefresh(null, now), true);
  assert.equal(s.needsRefresh('2026-11-30T09:00:01Z', now), false);
  assert.equal(s.needsRefresh('2026-11-30T09:00:00Z', now), true);
  assert.equal(s.needsRefresh('garbage', now), true);
});

function fakeDb(lastFetched) {
  const stored = [];
  return {
    stored,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: lastFetched ? { fetched_at: lastFetched } : null, error: null }) }) }),
      upsert: async (row) => {
        stored.push(row);
        return { error: null };
      },
    }),
  };
}

test('the job stores a good answer, skips when fresh, and survives a failed or bad fetch', async () => {
  const now = new Date('2026-11-30T12:00:00Z');
  const db = fakeDb(null);
  assert.equal((await s.refreshSentiment(db, async () => good, now)).status, 'stored');
  assert.equal(db.stored.length, 1);
  assert.equal(db.stored[0].source, 'Alternative.me');
  assert.equal(db.stored[0].key, 'crypto_fear_greed');

  const fresh = fakeDb('2026-11-30T11:00:00Z');
  const skipped = await s.refreshSentiment(fresh, async () => { throw new Error('should not fetch'); }, now);
  assert.equal(skipped.status, 'fresh');

  const down = fakeDb(null);
  const failed = await s.refreshSentiment(down, async () => { throw new Error('network'); }, now);
  assert.equal(failed.status, 'failed');
  assert.equal(down.stored.length, 0);

  const odd = fakeDb(null);
  assert.equal((await s.refreshSentiment(odd, async () => ({ data: [] }), now)).status, 'bad_answer');
  assert.equal(odd.stored.length, 0);
});
