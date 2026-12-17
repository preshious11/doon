const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { emptyReason, canShowAll } = load('src/lib/empty-state.ts');

const saturday = (market) => market === 'crypto';
const mondayNoon = () => true;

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

test('missing or mixed server session evidence does not claim the market is closed', () => {
  assert.equal(emptyReason('commodities', ['commodities'], () => undefined).kind, 'market');
  assert.equal(emptyReason('all', ['indices', 'commodities'], (market) => market === 'indices' ? false : undefined).kind, 'default');
});
