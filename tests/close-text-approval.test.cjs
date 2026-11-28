const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { visibleCloseText } = load('src/lib/close-text.ts');

test('an approved close text is shown', () => {
  assert.equal(visibleCloseText('It hit the stop.', 'approved'), 'It hit the stop.');
});

test('a close text that is waiting, rejected or missing is not shown', () => {
  assert.equal(visibleCloseText('It hit the stop.', 'pending_review'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', 'rejected'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', 'none'), undefined);
  assert.equal(visibleCloseText('It hit the stop.', null), undefined);
  assert.equal(visibleCloseText('It hit the stop.', undefined), undefined);
});

test('an approved but empty text is not shown', () => {
  assert.equal(visibleCloseText('', 'approved'), undefined);
  assert.equal(visibleCloseText(null, 'approved'), undefined);
});
