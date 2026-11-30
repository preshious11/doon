const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const f = load('src/lib/results-format.ts', {});
const c = load('src/lib/equity-chart.ts', {});
const words = { 'results.noLosses': 'No losses yet', 'results.sample.none': 'No finished signals yet', 'results.sample': '{n} signals, {from} to {to}', 'results.sample.one': '{n} signal, {from} to {to}' };
const t = (k, v) => (words[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => String(v?.[x]));

test('R is written with a sign and two decimals; nothing is never shown as zero', () => {
  assert.equal(f.formatR(1.2), '+1.20R');
  assert.equal(f.formatR(-0.354), '-0.35R');
  assert.equal(f.formatR(0), '0.00R');
  assert.equal(f.formatR(-0.001), '0.00R');
  assert.equal(f.formatR(null), '-');
});

test('profit factor says "no losses yet" instead of infinity or a blank', () => {
  assert.equal(f.formatProfitFactor({ profit_factor: null, no_losses: true }, t), 'No losses yet');
  assert.equal(f.formatProfitFactor({ profit_factor: 1.5, no_losses: false }, t), '1.50');
  assert.equal(f.formatProfitFactor({ profit_factor: 0, no_losses: false }, t), '0.00');
  assert.equal(f.formatProfitFactor({ profit_factor: null, no_losses: false }, t), '-');
});

test('a percentage always has its sample line: size and dates', () => {
  assert.equal(f.sampleLine({ n: 0, date_from: null, date_to: null }, t), 'No finished signals yet');
  assert.equal(f.sampleLine({ n: 1, date_from: '2026-11-01T12:00:00Z', date_to: '2026-11-01T12:00:00Z' }, t), '1 signal, 1 Nov 2026 to 1 Nov 2026');
  assert.equal(f.sampleLine({ n: 7, date_from: '2026-11-01T12:00:00Z', date_to: '2026-11-07T12:00:00Z' }, t), '7 signals, 1 Nov 2026 to 7 Nov 2026');
  assert.equal(f.formatPercent(57.14), '57.1%');
  assert.equal(f.formatPercent(null), '-');
});

test('equity bars: heights are relative to the lowest and highest running total, zero marked', () => {
  const r = c.equityBars([2, 3, 2, 1, 0, 3, 2]);
  assert.equal(r.bars.length, 7);
  assert.equal(r.min, 0);
  assert.equal(r.max, 3);
  assert.equal(r.zero, 0);
  assert.equal(r.bars[1].to, 1);
  const down = c.equityBars([-1, -2, 1]);
  assert.equal(down.min, -2);
  assert.equal(down.max, 1);
  assert.ok(Math.abs(down.zero - 2 / 3) < 1e-9);
  assert.equal(c.equityBars([]).bars.length, 0);
  assert.equal(c.equityBars([0, 0]).bars.length, 2);
});

test('long records are reduced to at most 60 bars and still end on the last total', () => {
  const totals = Array.from({ length: 200 }, (_, i) => i);
  const r = c.equityBars(totals);
  assert.ok(r.bars.length <= 60);
  assert.equal(r.max, 199);
  assert.equal(r.bars[r.bars.length - 1].to, 1);
});

test('timeframes are written the way the rest of the app writes them', () => {
  assert.equal(f.timeframeLabel('1h'), '1H');
  assert.equal(f.timeframeLabel('4h'), '4H');
  assert.equal(f.timeframeLabel('1d'), '1D');
  assert.equal(f.timeframeLabel('15m'), '15m');
});

test('the chart scale uses the true lowest and highest totals even when bars are grouped', () => {
  const totals = Array.from({ length: 130 }, (_, i) => (i === 61 ? -50 : -1));
  const r = c.equityBars(totals);
  assert.equal(r.min, -50);
  assert.ok(r.bars.every((b) => b.to >= 0 && b.to <= 1));
});
