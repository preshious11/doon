const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const s = load('src/lib/sentiment.ts', {});
const now = new Date('2026-11-30T12:00:00Z');
const row = (observed_at, value = 40, label = 'Fear') => ({ value, label, observed_at });

test('the card shows a fresh value and hides one older than three days', () => {
  assert.equal(s.sentimentVisible(row('2026-11-30T09:00:00Z'), now), true);
  assert.equal(s.sentimentVisible(row('2026-11-27T12:00:00Z'), now), true, 'exactly three days is still shown');
  assert.equal(s.sentimentVisible(row('2026-11-27T11:59:00Z'), now), false, 'a minute past three days is hidden');
});

test('the card is hidden when there is no value, a bad value, a bad time or a time in the future', () => {
  assert.equal(s.sentimentVisible(null, now), false);
  assert.equal(s.sentimentVisible(undefined, now), false);
  assert.equal(s.sentimentVisible(row('2026-11-30T09:00:00Z', 101), now), false);
  assert.equal(s.sentimentVisible(row('2026-11-30T09:00:00Z', -1), now), false);
  assert.equal(s.sentimentVisible(row('not a date'), now), false);
  assert.equal(s.sentimentVisible(row('2026-12-05T09:00:00Z'), now), false);
});

test('only people who follow crypto see it, and every label from the source has a wording key', () => {
  assert.equal(s.sentimentForMarkets(['forex', 'crypto']), true);
  assert.equal(s.sentimentForMarkets(['forex', 'stocks']), false);
  assert.equal(s.sentimentForMarkets([]), false);
  for (const label of ['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed']) assert.ok(s.sentimentLabelKey(label), label);
  assert.equal(s.sentimentLabelKey('Buy now'), null);
});
