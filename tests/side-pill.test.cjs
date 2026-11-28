const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('./helpers.cjs');

const { sideLabel } = load('src/lib/side.ts');
const read = (p) => fs.readFileSync(p, 'utf8');

test('Buy and Sell labels carry a word and an arrow direction', () => {
  assert.deepEqual({ ...sideLabel('buy') }, { word: 'Buy', direction: 'up' });
  assert.deepEqual({ ...sideLabel('sell') }, { word: 'Sell', direction: 'down' });
});

test('the Buy/Sell pill never uses the profit or loss colours', () => {
  const pill = read('src/components/side-pill.tsx');
  assert.ok(!/positive|negative/.test(pill), 'side-pill.tsx must not mention positive or negative colours');
  assert.ok(/neutral/.test(pill), 'the arrow must be drawn in its neutral form');
});

test('no screen colours the Buy/Sell word by direction any more', () => {
  const files = ['src/components/signal-card.tsx', 'src/components/signal-detail-header.tsx', 'src/components/article-related-signal.tsx', 'src/app/stats.tsx'];
  for (const f of files) {
    const text = read(f);
    assert.ok(!/side === 'buy' \? 'positive'/.test(text), `${f} still colours the side by direction`);
    assert.ok(text.includes('SidePill'), `${f} must use SidePill`);
  }
});

test('the experience-level hint ("Written for ...") is gone from the signal detail', () => {
  for (const f of ['src/data/signal-detail.ts', 'src/app/signal/[id].tsx', 'src/data/signal-detail-types.ts', 'src/data/prefs.ts']) {
    const text = read(f);
    assert.ok(!/Written for|rationaleChip|levelLabel/.test(text), `${f} still carries the level hint`);
  }
});

test('the Signal alerts switch changes both its settings in one save (two separate saves overwrote each other)', () => {
  const sheet = read('src/app/notifications-sheet.tsx');
  assert.ok(/setNotifications\(\{ signals: value, updates: value \}\)/.test(sheet), 'the sheet must save signals and updates together');
  assert.ok(!/setNotification\('signals'[^)]*\);\s*setNotification\('updates'/.test(sheet), 'two back-to-back saves must not come back');
  const context = read('src/state/setup-context.tsx');
  assert.ok(/latest\.current = \{ \.\.\.latest\.current, notifications: next \}/.test(context), 'the latest value must be kept at once');
});
