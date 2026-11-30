const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { historyLines, formatWhen } = load('src/lib/signal-history.ts', {});

const words = {
  'history.kind.published': 'Signal published',
  'history.kind.tp1_hit': 'Target 1 reached',
  'history.kind.stopped': 'Stopped out',
  'history.kind.levels_changed': 'A level was corrected',
  'history.level.stop_loss': 'Stop',
  'history.change': '{level} changed from {from} to {to}',
};
const t = (key, vars) => (words[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k]));

test('events come out oldest first whatever order they arrive in', () => {
  const rows = [
    { id: '3', signal_id: 's', kind: 'stopped', occurred_at: '2026-11-03T10:00:00Z', change: null },
    { id: '1', signal_id: 's', kind: 'published', occurred_at: '2026-11-01T10:00:00Z', change: null },
    { id: '2', signal_id: 's', kind: 'tp1_hit', occurred_at: '2026-11-02T10:00:00Z', change: null },
  ];
  assert.deepEqual([...historyLines(rows, t).map((l) => l.label)], ['Signal published', 'Target 1 reached', 'Stopped out']);
});

test('a corrected level appears as an event with what changed', () => {
  const rows = [
    { id: 'a', signal_id: 's', kind: 'published', occurred_at: '2026-11-01T10:00:00Z', change: null },
    { id: 'b', signal_id: 's', kind: 'levels_changed', occurred_at: '2026-11-01T11:00:00Z', change: { stop_loss: { from: '97.0000000000', to: 96.5 } } },
  ];
  const lines = historyLines(rows, t);
  assert.equal(lines[1].label, 'A level was corrected');
  assert.equal(lines[1].detail, 'Stop changed from 97 to 96.5');
});

test('unknown event kinds are skipped and no rows gives no lines', () => {
  assert.equal(historyLines([{ id: 'x', signal_id: 's', kind: 'mystery', occurred_at: '2026-11-01T10:00:00Z', change: null }], t).length, 0);
  assert.equal(historyLines([], t).length, 0);
});

test('time is written as day, month and hour', () => {
  assert.match(formatWhen('2026-11-28T14:05:00Z'), /^\d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}$/);
});
