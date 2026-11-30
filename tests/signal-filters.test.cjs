const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const f = load('src/lib/signal-filters.ts', {});

// entry 100, stop 95 (risk 5): tp2 110 -> reward 10 -> 2R
const sig = (timeframe, tp2, extra = {}) => ({ timeframe, numbers: { entry: 100, sl: 95, tp1: 105, tp2 }, ...extra });
const list = [sig('1H', 110), sig('4H', 107.5), sig('1H', 117.5), sig('4H', null)];

test('no filter keeps every signal', () => {
  assert.equal(f.applyFilters(list, f.DEFAULT_FILTERS).length, 4);
  assert.equal(f.filtersActive(f.DEFAULT_FILTERS), false);
});

test('timeframe is multi-select: none selected means all, two selected means either', () => {
  assert.equal(f.applyFilters(list, { timeframes: ['1H'], minRewardToRisk: 0 }).length, 2);
  assert.equal(f.applyFilters(list, { timeframes: ['1H', '4H'], minRewardToRisk: 0 }).length, 4);
  assert.equal(f.applyFilters(list, { timeframes: ['1D'], minRewardToRisk: 0 }).length, 0);
});

test('minimum reward-to-risk uses the second target, or the first when there is no second; the limit itself passes', () => {
  // ratios: 2.0, 1.5, 3.5, 1.0 (no tp2: tp1 at 105 -> 1R)
  assert.deepEqual([...f.applyFilters(list, { timeframes: [], minRewardToRisk: 1.5 }).map((s) => f.rewardToRisk(s.numbers))], [2, 1.5, 3.5]);
  assert.equal(f.applyFilters(list, { timeframes: [], minRewardToRisk: 2 }).length, 2);
  assert.equal(f.applyFilters(list, { timeframes: [], minRewardToRisk: 3 }).length, 1);
});

test('both filters together; a signal with no figures never passes a minimum', () => {
  assert.equal(f.applyFilters(list, { timeframes: ['4H'], minRewardToRisk: 1.5 }).length, 1);
  assert.equal(f.applyFilters([{ timeframe: '1H' }], { timeframes: [], minRewardToRisk: 1.5 }).length, 0);
  assert.equal(f.rewardToRisk({ entry: 5, sl: 5, tp1: 6, tp2: 7 }), null);
});

test('toggling a timeframe adds and removes it; reset is the default', () => {
  const on = f.toggleTimeframe(f.DEFAULT_FILTERS, '1H');
  assert.deepEqual([...on.timeframes], ['1H']);
  assert.deepEqual([...f.toggleTimeframe(on, '1H').timeframes], []);
  assert.equal(f.filtersActive(on), true);
});

test('saved filters are checked: unknown timeframes and odd minimums are dropped', () => {
  const clean = f.sanitizeFilters({ timeframes: ['1H', 'bogus', 7], minRewardToRisk: 2 }, ['15m', '1H', '4H', '1D']);
  assert.deepEqual([...clean.timeframes], ['1H']);
  assert.equal(clean.minRewardToRisk, 2);
  assert.equal(f.sanitizeFilters({ minRewardToRisk: 9 }, []).minRewardToRisk, 0);
  assert.equal(f.sanitizeFilters(null, []).timeframes.length, 0);
});
