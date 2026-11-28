const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { visibleCloseText } = load('src/lib/close-line.ts');

test('a close text that passed every check is shown', () => {
  assert.equal(visibleCloseText('It hit the stop.', 'ready'), 'It hit the stop.');
});

test('a close text that is still pending, was given up on or is missing is not shown', () => {
  assert.equal(visibleCloseText('It hit the stop.', 'pending'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', 'gave_up'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', 'none'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', null), undefined);
  assert.equal(visibleCloseText('It hit the stop.', undefined), undefined);
});

test('a ready but empty text is not shown', () => {
  assert.equal(visibleCloseText('', 'ready'), undefined);
  assert.equal(visibleCloseText(null, 'ready'), undefined);
});
