const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { tradeResult, formatResult } = load('src/data/trade-result.ts');

// entry 100, stop 97 (risk 3), TP1 103 for a buy; mirrored for a sell
const buy = (current) => tradeResult({ side: 'buy', entry: 100, stop: 97, target: 103, current });
const sell = (current) => tradeResult({ side: 'sell', entry: 100, stop: 103, target: 97, current });

test('buy, price up: profit, green, plus sign, bar toward the target', () => {
  const r = buy(101.5);
  assert.equal(r.label, '+1.50%');
  assert.equal(r.tone, 'positive');
  assert.equal(r.progressTone, 'positive');
  assert.equal(r.progressToward, 'target');
  assert.equal(r.progressPct, 50);
});

test('buy, price down: loss, red, minus sign, bar toward the stop', () => {
  const r = buy(98.5);
  assert.equal(r.label, '−1.50%');
  assert.equal(r.tone, 'negative');
  assert.equal(r.progressTone, 'negative');
  assert.equal(r.progressToward, 'stop');
  assert.equal(r.progressPct, 50);
});

test('sell, price down: this is a PROFIT, green, plus sign, bar toward the target', () => {
  const r = sell(98.5);
  assert.equal(r.label, '+1.50%');
  assert.equal(r.tone, 'positive');
  assert.equal(r.progressTone, 'positive');
  assert.equal(r.progressToward, 'target');
  assert.equal(r.progressPct, 50);
});

test('sell, price up: this is a LOSS, red, minus sign, bar toward the stop', () => {
  const r = sell(101.5);
  assert.equal(r.label, '−1.50%');
  assert.equal(r.tone, 'negative');
  assert.equal(r.progressTone, 'negative');
  assert.equal(r.progressToward, 'stop');
  assert.equal(r.progressPct, 50);
});

test('flat: grey, no sign, empty bar', () => {
  for (const r of [buy(100), sell(100), buy(100.001), sell(99.999)]) {
    assert.equal(r.label, '0.00%');
    assert.equal(r.tone, 'neutral');
    assert.equal(r.progressTone, 'neutral');
    assert.equal(r.progressToward, 'none');
    assert.equal(r.progressPct, 0);
  }
});

test('a buy and a sell with the same favourable move look identical', () => {
  const a = buy(102);
  const b = sell(98);
  assert.equal(a.label, b.label);
  assert.equal(a.tone, b.tone);
  assert.equal(a.progressTone, b.progressTone);
  assert.equal(a.progressPct, b.progressPct);
});

test('the bar never leaves 0 to 100 even past the target or the stop', () => {
  assert.equal(buy(110).progressPct, 100);
  assert.equal(buy(80).progressPct, 100);
  assert.equal(sell(90).progressPct, 100);
  assert.equal(sell(120).progressPct, 100);
});

test('no price or a bad price gives no result instead of a wrong one', () => {
  assert.equal(buy(null), null);
  assert.equal(buy(undefined), null);
  assert.equal(buy(0), null);
  assert.equal(buy(NaN), null);
});

test('formatResult uses a true minus sign and two decimals', () => {
  assert.equal(formatResult(-0.126).label, '−0.13%');
  assert.equal(formatResult(0.126).label, '+0.13%');
  assert.equal(formatResult(0).tone, 'neutral');
});
