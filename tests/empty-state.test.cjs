const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const hours = load('src/lib/market-hours.ts', {});
const { emptyReason, canShowAll } = load('src/lib/empty-state.ts', { '@/lib/market-hours': hours });

const saturday = new Date('2026-11-28T15:00:00Z');
const mondayNoon = new Date('2026-11-30T17:00:00Z'); // 12:00 in New York, stocks open

test('a chosen market that is closed says it is closed', () => {
  assert.deepEqual({ ...emptyReason('stocks', ['stocks', 'crypto'], saturday) }, { kind: 'closed', market: 'stocks' });
  assert.deepEqual({ ...emptyReason('forex', ['forex', 'crypto'], saturday) }, { kind: 'closed', market: 'forex' });
});

test('a chosen market that is open but has nothing says there are no signals for it', () => {
  assert.deepEqual({ ...emptyReason('stocks', ['stocks'], mondayNoon) }, { kind: 'market', market: 'stocks' });
  assert.deepEqual({ ...emptyReason('crypto', ['crypto', 'stocks'], saturday) }, { kind: 'market', market: 'crypto' });
});

test('with all markets chosen: every followed market closed says closed; one open market keeps the normal text', () => {
  assert.deepEqual({ ...emptyReason('all', ['stocks'], saturday) }, { kind: 'closed', market: 'stocks' });
  assert.deepEqual({ ...emptyReason('all', ['stocks', 'forex'], saturday) }, { kind: 'closed', market: 'several' });
  assert.deepEqual({ ...emptyReason('all', ['stocks', 'crypto'], saturday) }, { kind: 'default' });
  assert.deepEqual({ ...emptyReason('all', ['stocks'], mondayNoon) }, { kind: 'default' });
});

test('show all is offered only when it would show something else', () => {
  assert.equal(canShowAll('all', ['stocks', 'crypto']), false, 'already showing all');
  assert.equal(canShowAll('stocks', ['stocks']), false, 'only one market: all is the same list');
  assert.equal(canShowAll('stocks', ['stocks', 'crypto']), true);
});
