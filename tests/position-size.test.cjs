const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { positionSize, parseAmount } = load('src/lib/position-size.ts', {});

const plain = (r) => ({ ...r });

test('crypto buy: 10,000 account, 1% risk, entry 100, stop 95 -> risk 100, distance 5, 20 units', () => {
  const r = plain(positionSize({ account: 10000, riskPercent: 1, entry: 100, stop: 95, kind: 'crypto' }));
  assert.deepEqual(r, { ok: true, riskAmount: 100, distance: 5, units: 20, highRisk: false });
});

test('crypto sizes are rounded down to four significant figures, never up', () => {
  // risk 100, distance 3 -> 33.3333... -> 33.33
  const r = positionSize({ account: 10000, riskPercent: 1, entry: 100, stop: 97, kind: 'crypto' });
  assert.equal(r.units, 33.33);
  // a small coin: risk 50, distance 0.0003 -> 166666.67 -> 166600
  const small = positionSize({ account: 5000, riskPercent: 1, entry: 0.0123, stop: 0.012, kind: 'crypto' });
  assert.equal(small.units, 166600);
});

test('stock: whole shares, rounded down. 25,000 at 2%, entry 50, stop 48 -> 250 shares; 10,000 at 1%, 33.33 to 32.10 -> 81', () => {
  assert.equal(positionSize({ account: 25000, riskPercent: 2, entry: 50, stop: 48, kind: 'stock' }).units, 250);
  const r = positionSize({ account: 10000, riskPercent: 1, entry: 33.33, stop: 32.1, kind: 'stock' });
  assert.equal(r.units, 81); // 100 / 1.23 = 81.30
  assert.ok(Math.abs(r.distance - 1.23) < 1e-9);
});

test('forex: 5,000 at 1%, entry 1.1000, stop 1.0950 -> 10,000 units = 0.10 lots, despite floating point dust', () => {
  const r = positionSize({ account: 5000, riskPercent: 1, entry: 1.1, stop: 1.095, kind: 'forex' });
  assert.equal(r.units, 10000);
  assert.equal(r.lots, 0.1);
  assert.equal(r.riskAmount, 50);
});

test('forex lots are rounded down to 0.01: 33,333 units is 0.33 lots', () => {
  const r = positionSize({ account: 10000, riskPercent: 1, entry: 1.0, stop: 0.997, kind: 'forex' }); // 100 / 0.003 = 33333.33
  assert.equal(r.units, 33333);
  assert.equal(r.lots, 0.33);
});

test('a sell has the stop above the entry: 8,000 at 0.5%, entry 100, stop 104 -> risk 40, distance 4, 10 units', () => {
  const r = positionSize({ account: 8000, riskPercent: 0.5, entry: 100, stop: 104, kind: 'crypto' });
  assert.deepEqual(plain(r), { ok: true, riskAmount: 40, distance: 4, units: 10, highRisk: false });
});

test('a zero distance between entry and stop is refused', () => {
  assert.deepEqual(plain(positionSize({ account: 1000, riskPercent: 1, entry: 5, stop: 5, kind: 'stock' })), { ok: false, reason: 'distance' });
});

test('invalid input is refused: no account, a negative or missing risk, a risk above the 10% cap', () => {
  const base = { entry: 100, stop: 95, kind: 'crypto' };
  assert.equal(positionSize({ ...base, account: 0, riskPercent: 1 }).reason, 'account');
  assert.equal(positionSize({ ...base, account: -5, riskPercent: 1 }).reason, 'account');
  assert.equal(positionSize({ ...base, account: Number.NaN, riskPercent: 1 }).reason, 'account');
  assert.equal(positionSize({ ...base, account: 1000, riskPercent: 0 }).reason, 'risk');
  assert.equal(positionSize({ ...base, account: 1000, riskPercent: -1 }).reason, 'risk');
  assert.equal(positionSize({ ...base, account: 1000, riskPercent: 10.01 }).reason, 'riskCap');
  assert.equal(positionSize({ ...base, account: 1000, riskPercent: 10 }).ok, true, '10% exactly is allowed');
});

test('a risk above 3% warns but still works', () => {
  assert.equal(positionSize({ account: 1000, riskPercent: 3, entry: 100, stop: 95, kind: 'crypto' }).highRisk, false);
  assert.equal(positionSize({ account: 1000, riskPercent: 3.5, entry: 100, stop: 95, kind: 'crypto' }).highRisk, true);
});

test('typed amounts: thousands separators, decimal commas, junk', () => {
  assert.equal(parseAmount('1000'), 1000);
  assert.equal(parseAmount('1,000'), 1000);
  assert.equal(parseAmount('1 000.50'), 1000.5);
  assert.equal(parseAmount('2,5'), 2.5);
  assert.equal(parseAmount('1,234.5'), 1234.5);
  assert.ok(Number.isNaN(parseAmount('')));
  assert.ok(Number.isNaN(parseAmount('abc')));
  assert.ok(Number.isNaN(parseAmount('-5')));
  assert.ok(Number.isNaN(parseAmount('1e5')));
});
