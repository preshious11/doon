const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { marketPills, lessonRank } = load('src/data/market-pills.ts');
const { trimToSentence } = load('src/utils/text.ts');

test('one market: no pills at all', () => {
  assert.deepEqual(Array.from(marketPills(['crypto'])), []);
  assert.deepEqual(Array.from(marketPills([])), []);
});

test('two or more markets: All first, then one pill per chosen market in the order chosen', () => {
  assert.deepEqual(Array.from(marketPills(['forex', 'crypto'])), ['all', 'forex', 'crypto']);
  assert.deepEqual(Array.from(marketPills(['stocks', 'indices', 'crypto'])), ['all', 'stocks', 'indices', 'crypto']);
});

test('All is never shown for a single market', () => {
  assert.equal(marketPills(['commodities']).includes('all'), false);
});

const levels = ['starter', 'building', 'experienced', 'expert'];

test('lessons: own level first, then easier levels, never harder ones', () => {
  assert.equal(lessonRank(levels, 'experienced', 'experienced'), 0);
  assert.equal(lessonRank(levels, 'experienced', 'building'), 1);
  assert.equal(lessonRank(levels, 'experienced', 'starter'), 2);
  assert.equal(lessonRank(levels, 'experienced', 'expert'), null);
  assert.equal(lessonRank(levels, 'starter', 'building'), null);
});

test('lessons: a person with no level yet sees everything in the stored order', () => {
  assert.equal(lessonRank(levels, null, 'expert'), 0);
});

test('trimToSentence keeps short text whole', () => {
  assert.equal(trimToSentence('One short sentence.', 100), 'One short sentence.');
});

test('trimToSentence stops at a sentence end that fits, never mid-word', () => {
  const text = 'First sentence is here. Second sentence is also here and keeps going for a while. Third sentence is not needed at all for this card.';
  const out = trimToSentence(text, 90);
  assert.ok(out.endsWith('.'), out);
  assert.ok(out.length <= 90, out);
  assert.equal(out, 'First sentence is here. Second sentence is also here and keeps going for a while.');
});

test('trimToSentence with one very long sentence cuts at a whole word and adds an ellipsis', () => {
  const text = 'This is one extremely long sentence without any full stop that just keeps running on and on and on past the limit we set for it';
  const out = trimToSentence(text, 60);
  assert.ok(out.endsWith('…'));
  assert.ok(!/\s…$/.test(out));
  const body = out.slice(0, -1);
  assert.ok(text.startsWith(body));
  assert.ok(text[body.length] === ' ', 'cut falls on a word boundary');
});

test('trimToSentence collapses messy whitespace', () => {
  assert.equal(trimToSentence('A   spaced \n out    line.', 100), 'A spaced out line.');
});
