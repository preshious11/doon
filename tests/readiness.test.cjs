const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const win = load('src/lib/entry-window.ts');

test('a signal can be entered for two bars of its own timeframe, then it is no longer valid', () => {
  const p = '2026-12-04T10:00:00Z';
  assert.equal(win.entryValidUntil(p, '1h').toISOString(), '2026-12-04T12:00:00.000Z');
  assert.equal(win.entryValidUntil(p, '4h').toISOString(), '2026-12-04T18:00:00.000Z');
  assert.equal(win.entryValidUntil(p, '1d').toISOString(), '2026-12-06T10:00:00.000Z');
  assert.equal(win.entryExpired(p, '1h', Date.parse('2026-12-04T11:59:00Z')), false);
  assert.equal(win.entryExpired(p, '1h', Date.parse('2026-12-04T12:01:00Z')), true);
  assert.equal(win.entryValidUntil(p, 'weekly'), null, 'an unknown timeframe never expires a signal by guesswork');
});

test('the error report sends only a fixed code and platform', () => {
  const src = require('node:fs').readFileSync('src/lib/error-report.ts', 'utf8');
  assert.match(src, /supabase\.rpc\('report_app_error',\s*\{\s*p_message: fatal === true \? 'js_fatal' : 'js_uncaught',\s*p_platform: Platform\.OS,\s*\}/);
  assert.match(src, /reportError\(fatal\);\s*previous\(error, fatal\)/);
});

test('a version below the minimum is older, compared number by number', () => {
  const v = load('src/lib/version-compare.ts');
  assert.equal(v.isOlderVersion('1.2.0', '1.10.0'), true);
  assert.equal(v.isOlderVersion('1.10.0', '1.2.0'), false);
  assert.equal(v.isOlderVersion('1.0.0', '1.0.0'), false);
  assert.equal(v.isOlderVersion('1.0', '1.0.1'), true);
  assert.equal(v.isOlderVersion('2.0.0', '0.0.0'), false, 'the default minimum never blocks');
});
