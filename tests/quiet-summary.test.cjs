const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { quietLines } = load('src/lib/quiet-summary.ts', {});

const words = {
  'quiet.checked': 'In the last 24 hours we checked {assets} on {timeframes}.',
  'quiet.assets': '{n} assets',
  'quiet.assets.one': '{n} asset',
  'quiet.frames': '{n} timeframes',
  'quiet.frames.one': '{n} timeframe',
  'quiet.none': 'The rules found no setups.',
  'quiet.found': 'The rules found {found} setups. {down} were turned down.',
  'quiet.found.reason': 'The rules found {found} setups. {down} were turned down, mostly because {reason}.',
  'quiet.next': 'The next check is at {time}.',
  'quiet.reason.too_close': 'they were too close to another open idea',
  'quiet.reason.quality': 'they did not pass quality checks',
};
const t = (k, v) => (words[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => String(v?.[x]));
const lines = (s) => [...quietLines(s, t)];
const base = { assets_checked: 154, timeframes_checked: 3, setups_found: 10, turned_down: 8, reasons: [{ category: 'quality', count: 1 }, { category: 'too_close', count: 7 }], next_check_at: '2026-11-30T12:35:00' };

test('three plain lines: what was checked, what was found and the main reason, when the next check is', () => {
  assert.deepEqual(lines(base), [
    'In the last 24 hours we checked 154 assets on 3 timeframes.',
    'The rules found 10 setups. 8 were turned down, mostly because they were too close to another open idea.',
    'The next check is at 12:35.',
  ]);
});

test('one asset and one timeframe are singular', () => {
  assert.equal(lines({ ...base, assets_checked: 1, timeframes_checked: 1 })[0], 'In the last 24 hours we checked 1 asset on 1 timeframe.');
});

test('when nothing was found it says so, and no reason is given', () => {
  assert.deepEqual(lines({ ...base, setups_found: 0, turned_down: 0, reasons: [] }).slice(0, 2), ['In the last 24 hours we checked 154 assets on 3 timeframes.', 'The rules found no setups.']);
});

test('setups found but none turned down: no reason is invented', () => {
  assert.equal(lines({ ...base, setups_found: 2, turned_down: 0, reasons: [] })[1], 'The rules found 2 setups. 0 were turned down.');
});

test('an unknown category is ignored, never shown raw', () => {
  const out = lines({ ...base, reasons: [{ category: 'internal_rule_x', count: 9 }] }).join(' ');
  assert.ok(!out.includes('internal_rule_x') && !out.includes('mostly because'));
});

test('an answer that cannot be trusted gives no lines', () => {
  assert.equal(lines(null).length, 0);
  assert.equal(lines({ ...base, assets_checked: 0 }).length, 0, 'nothing was checked: say nothing rather than a false picture');
  assert.equal(lines({ ...base, setups_found: -1 }).length, 0);
  assert.equal(lines({ ...base, next_check_at: 'nope' }).length, 2, 'a bad time only drops the last line');
});
