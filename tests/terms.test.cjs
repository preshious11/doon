const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const t = load('src/lib/terms.ts');
const NOW = Date.parse('2026-11-28T12:00:00Z');
const ago = (ms) => new Date(NOW - ms).toISOString();

test('a person who has accepted nothing must accept', () => {
  assert.equal(t.needsTermsAcceptance(null, '2026-11-24'), true);
  assert.equal(t.needsTermsAcceptance(undefined, '2026-11-24'), true);
});

test('accepting the current version is enough', () => {
  assert.equal(t.needsTermsAcceptance('2026-11-24', '2026-11-24'), false);
});

test('a new version asks everyone again', () => {
  assert.equal(t.needsTermsAcceptance('2026-11-24', '2027-02-01'), true);
});

test('nobody is blocked when the current version is not known', () => {
  assert.equal(t.needsTermsAcceptance(null, undefined), false);
  assert.equal(t.needsTermsAcceptance(null, ''), false);
});

test('Accept stays disabled until the very end of long text', () => {
  const long = { viewHeight: 700, contentHeight: 3000 };
  assert.equal(t.acceptEnabled({ ...long, offsetY: 0 }), false);
  assert.equal(t.acceptEnabled({ ...long, offsetY: 1500 }), false);
  assert.equal(t.acceptEnabled({ ...long, offsetY: 2200 }), false);
  assert.equal(t.acceptEnabled({ ...long, offsetY: 2276 }), true, 'within a few pixels of the end counts');
  assert.equal(t.acceptEnabled({ ...long, offsetY: 2300 }), true);
});

test('text shorter than the screen enables Accept at once', () => {
  assert.equal(t.acceptEnabled({ viewHeight: 800, contentHeight: 600, offsetY: 0 }), true);
  assert.equal(t.acceptEnabled({ viewHeight: 800, contentHeight: 800, offsetY: 0 }), true);
});

test('nothing is enabled before the screen has been measured', () => {
  assert.equal(t.acceptEnabled({ viewHeight: 0, contentHeight: 0, offsetY: 0 }), false);
});

test('large fonts make the text longer, so more scrolling is needed', () => {
  const normal = { viewHeight: 700, contentHeight: 650 };
  const large = { viewHeight: 700, contentHeight: 1100 };
  assert.equal(t.acceptEnabled({ ...normal, offsetY: 0 }), true);
  assert.equal(t.acceptEnabled({ ...large, offsetY: 0 }), false);
});

test('an account made under a minute ago is a new sign-up; older ones are not', () => {
  assert.equal(t.isNewAccount(ago(5_000), NOW), true);
  assert.equal(t.isNewAccount(ago(59_000), NOW), true);
  assert.equal(t.isNewAccount(ago(61_000), NOW), false);
  assert.equal(t.isNewAccount(ago(3 * 24 * 3600 * 1000), NOW), false);
  assert.equal(t.isNewAccount(null, NOW), false);
  assert.equal(t.isNewAccount('not a date', NOW), false);
  assert.equal(t.isNewAccount(new Date(NOW + 60_000).toISOString(), NOW), false, 'a time in the future is not trusted');
});

test('the gate shows the sign-up agreement for a new provider account, the one-time screen for an old one, and nothing when accepted', () => {
  assert.equal(t.termsGateMode(null, '2026-11-24', ago(10_000), NOW), 'new');
  assert.equal(t.termsGateMode(null, '2026-11-24', ago(10 * 24 * 3600 * 1000), NOW), 'returning');
  assert.equal(t.termsGateMode('2026-11-24', '2026-11-24', ago(10_000), NOW), 'none');
  assert.equal(t.termsGateMode('2026-11-24', '2026-12-31', ago(10 * 24 * 3600 * 1000), NOW), 'returning');
  assert.equal(t.termsGateMode(null, undefined, ago(10_000), NOW), 'none');
});

test('a normal sign-in of someone who accepted never shows anything', () => {
  for (const age of [1_000, 100_000, 400 * 24 * 3600 * 1000]) assert.equal(t.termsGateMode('2026-11-24', '2026-11-24', ago(age), NOW), 'none');
});
