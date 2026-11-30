const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { numbersIn, numbersAllowed, checkGeneratedText } = load('supabase/functions/run-pipeline/ai-safety.ts', { './ai-close-checks.ts': load('supabase/functions/run-pipeline/ai-close-checks.ts'), './ai-checks.ts': load('supabase/functions/run-pipeline/ai-checks.ts') });

const facts = {
  asset: 'ADA/USDT',
  direction: 'buy',
  timeframe: '1-hour',
  levels: { entry: '0.4521', stop: '0.4410', tp1: '0.4632', tp2: '0.4743', tp3: '0.4854' },
  rule: 'EMA 20 crossed above EMA 50. Stop is 1.5 x ATR(14) below entry; targets are 1, 2 and 3 times that risk.',
  result_r: 2,
};
const GOOD = 'ADA/USDT pushed up through a slower average on the one-hour chart, which often marks the start of a rise. The idea fails if it drops back to 0.4410, where the stop sits. The first target is 0.4632.';

test('a number that is in the facts is allowed', () => {
  assert.equal(numbersAllowed('The stop is 0.4410.', facts).ok, true);
  assert.equal(numbersAllowed('It risked 1.5 times the ATR(14).', facts).ok, true);
});

test('a number that is NOT in the facts is rejected', () => {
  const r = numbersAllowed('Price could reach 0.5000 soon.', facts);
  assert.equal(r.ok, false);
  assert.deepEqual(Array.from(r.unknown), [0.5]);
});

test('labels glued to letters are not counted as figures', () => {
  assert.deepEqual(Array.from(numbersIn('TP1 and EMA50 on the 1H chart')), []);
});

test('formatting does not matter: 1,234 and 1234 are the same number', () => {
  assert.equal(numbersAllowed('At 1,234 it fails.', { stop: '1234' }).ok, true);
});

test('a good text passes', () => {
  assert.equal(checkGeneratedText(GOOD, facts).ok, true);
});

test('a text with an invented level is rejected', () => {
  const r = checkGeneratedText(GOOD.replace('0.4632', '0.4999'), facts);
  assert.equal(r.ok, false);
  assert.match(r.reason, /number not in the facts/);
});

test('banned phrases, hype, emoji, lists and exclamation marks are rejected', () => {
  const base = GOOD;
  for (const bad of [
    base + " It's important to note that markets move.",
    base + ' You should wait for confirmation of the move.',
    base + ' This is a robust setup with a clear edge to it.',
    base + ' Great setup!',
    base + ' 🚀 up we go with the trend continuing.',
    '- ' + base,
  ]) {
    assert.equal(checkGeneratedText(bad, facts).ok, false, bad);
  }
});

test('too short or too long is rejected', () => {
  assert.equal(checkGeneratedText('Price rose.', facts).ok, false);
  assert.equal(checkGeneratedText('word '.repeat(200), facts).ok, false);
});

test('surrounding quotes are stripped before saving', () => {
  const r = checkGeneratedText('"' + GOOD + '"', facts);
  assert.equal(r.ok, true);
  assert.equal(r.text, GOOD);
});

test('numbers spelled out in words must be in the facts too', () => {
  assert.equal(checkGeneratedText('ADA/USDT closed below the lowest point of the last twenty candles on the one-hour chart. The idea fails if it climbs back to 0.4410, where the stop sits.', facts).ok, true);
  const r = checkGeneratedText('ADA/USDT dropped after nearly seven hours and then kept sliding lower on the one-hour chart. The idea fails at 0.4410 where the stop sits.', facts);
  assert.equal(r.ok, false);
  assert.match(r.reason, /number not in the facts/);
});

test('a new candidate must not describe a result; a closed signal may', () => {
  const text = 'Price pushed above a slower average on the one-hour chart, which often marks the start of a rise. The first target is 0.4632 and the stop is 0.4410, so the trade resulted in a gain of 1R.';
  assert.equal(checkGeneratedText(text, facts, 'candidate').ok, false);
  assert.equal(checkGeneratedText(text, facts, 'close').ok, true);
});
