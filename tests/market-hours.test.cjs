const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { marketIsClosed, allMarketsClosed } = load('src/lib/market-hours.ts', {});

const at = (iso) => new Date(iso);

test('crypto never closes', () => {
  assert.equal(marketIsClosed('crypto', at('2026-11-28T12:00:00Z')), false); // a Saturday
  assert.equal(marketIsClosed('crypto', at('2026-11-30T03:00:00Z')), false);
});

test('forex, indices and commodities close for the weekend only', () => {
  for (const kind of ['forex', 'indices', 'commodities']) {
    assert.equal(marketIsClosed(kind, at('2026-11-27T21:59:00Z')), false, kind + ' Friday before 22:00 UTC');
    assert.equal(marketIsClosed(kind, at('2026-11-27T22:00:00Z')), true, kind + ' Friday 22:00 UTC');
    assert.equal(marketIsClosed(kind, at('2026-11-28T10:00:00Z')), true, kind + ' Saturday');
    assert.equal(marketIsClosed(kind, at('2026-11-29T21:59:00Z')), true, kind + ' Sunday before 22:00 UTC');
    assert.equal(marketIsClosed(kind, at('2026-11-29T22:00:00Z')), false, kind + ' Sunday 22:00 UTC');
    assert.equal(marketIsClosed(kind, at('2026-11-30T12:00:00Z')), false, kind + ' Monday');
  }
});

test('US stocks are open 9:30 to 16:00 New York time on weekdays (winter time)', () => {
  // 2026-11-30 is a Monday and New York is on winter time (UTC-5): the open is 14:30 UTC, the close 21:00 UTC.
  assert.equal(marketIsClosed('stocks', at('2026-11-30T14:29:00Z')), true);
  assert.equal(marketIsClosed('stocks', at('2026-11-30T14:30:00Z')), false);
  assert.equal(marketIsClosed('stocks', at('2026-11-30T20:59:00Z')), false);
  assert.equal(marketIsClosed('stocks', at('2026-11-30T21:00:00Z')), true);
});

test('US stocks follow daylight saving time (UTC-4): the open is 13:30 UTC', () => {
  // 2026-07-15 is a Wednesday.
  assert.equal(marketIsClosed('stocks', at('2026-07-15T13:29:00Z')), true);
  assert.equal(marketIsClosed('stocks', at('2026-07-15T13:30:00Z')), false);
  assert.equal(marketIsClosed('stocks', at('2026-07-15T19:59:00Z')), false);
  assert.equal(marketIsClosed('stocks', at('2026-07-15T20:00:00Z')), true);
});

test('daylight saving starts on the second Sunday of March and ends on the first Sunday of November', () => {
  // 2026: starts Sunday 8 March, ends Sunday 1 November.
  assert.equal(marketIsClosed('stocks', at('2026-03-09T13:30:00Z')), false, 'Monday 9 March: summer time, open at 13:30 UTC');
  assert.equal(marketIsClosed('stocks', at('2026-03-06T13:30:00Z')), true, 'Friday 6 March: winter time, 13:30 UTC is 8:30 local');
  assert.equal(marketIsClosed('stocks', at('2026-11-02T13:30:00Z')), true, 'Monday 2 November: winter time, 13:30 UTC is 8:30 local');
  assert.equal(marketIsClosed('stocks', at('2026-10-30T13:30:00Z')), false, 'Friday 30 October: summer time');
});

test('US stocks are closed at the weekend', () => {
  assert.equal(marketIsClosed('stocks', at('2026-11-28T15:00:00Z')), true);
  assert.equal(marketIsClosed('stocks', at('2026-11-29T15:00:00Z')), true);
});

test('all markets closed only when the person follows markets and every one is closed', () => {
  const saturday = at('2026-11-28T15:00:00Z');
  assert.equal(allMarketsClosed(['forex', 'stocks'], saturday), true);
  assert.equal(allMarketsClosed(['forex', 'crypto'], saturday), false, 'crypto is open');
  assert.equal(allMarketsClosed([], saturday), false, 'no markets followed');
});
