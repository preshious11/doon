const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { needsTermsAcceptance } = load('src/lib/terms.ts');

test('a person who has accepted nothing must accept', () => {
  assert.equal(needsTermsAcceptance(null, '2026-11-24'), true);
  assert.equal(needsTermsAcceptance(undefined, '2026-11-24'), true);
});

test('accepting the current version is enough', () => {
  assert.equal(needsTermsAcceptance('2026-11-24', '2026-11-24'), false);
});

test('a new version asks everyone again', () => {
  assert.equal(needsTermsAcceptance('2026-11-24', '2027-02-01'), true);
});

test('nobody is blocked when the current version is not known', () => {
  assert.equal(needsTermsAcceptance(null, undefined), false);
  assert.equal(needsTermsAcceptance(null, ''), false);
});
