const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { parseResult } = load('src/lib/journal.ts', {});
const p = (s) => ({ ...parseResult(s) });

test('a person types their own result in R', () => {
  assert.deepEqual(p('-0.4'), { ok: true, value: -0.4 });
  assert.deepEqual(p('1,5'), { ok: true, value: 1.5 });
  assert.deepEqual(p('2R'), { ok: true, value: 2 });
  assert.deepEqual(p('+0.333'), { ok: true, value: 0.33 });
  assert.deepEqual(p('  '), { ok: true, value: null });
});

test('anything that is not a number is refused, and so is an absurd one', () => {
  assert.equal(p('abc').ok, false);
  assert.equal(p('1e5').ok, false);
  assert.equal(p('--1').ok, false);
  assert.equal(p('1001').ok, false);
  assert.equal(p('-1000').ok, true);
});
