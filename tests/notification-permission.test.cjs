const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { openingStep, afterAllow, switchStep } = load('src/lib/notification-permission.ts');

const undetermined = { status: 'undetermined', canAskAgain: true };
const granted = { status: 'granted', canAskAgain: true };
const deniedCanAsk = { status: 'denied', canAskAgain: true };
const deniedFinal = { status: 'denied', canAskAgain: false };

test('first ask: Doon\'s sheet is shown once on a fresh install', () => {
  assert.equal(openingStep(undetermined, false), 'ask_system_now');
});

test('allowed: the device is registered and the sheet is never shown', () => {
  assert.equal(openingStep(granted, false), 'register');
  assert.equal(openingStep(granted, true), 'register');
  assert.equal(afterAllow(granted), 'register');
});

test('asked once per install: after the sheet was shown it never comes back on its own', () => {
  assert.equal(openingStep(undetermined, true), 'nothing');
  assert.equal(openingStep(deniedCanAsk, true), 'nothing');
});

test('denied and the phone cannot ask again: no sheet and no automatic Settings', () => {
  assert.equal(openingStep(deniedFinal, false), 'nothing');
  assert.equal(openingStep(deniedFinal, true), 'nothing');
});

test('Allow that the system refuses ends quietly, with no redirect', () => {
  assert.equal(afterAllow(deniedCanAsk), 'stay');
  assert.equal(afterAllow(deniedFinal), 'stay');
  assert.equal(afterAllow(undetermined), 'stay');
});

test('Profile switches: save when allowed, ask the system when it still can, Settings sheet only when it cannot', () => {
  assert.equal(switchStep(granted), 'save');
  assert.equal(switchStep(undetermined), 'ask_system');
  assert.equal(switchStep(deniedCanAsk), 'ask_system');
  assert.equal(switchStep(deniedFinal), 'show_settings_sheet');
});

test('Settings is offered nowhere except the Profile switch step', () => {
  for (const os of [undetermined, granted, deniedCanAsk, deniedFinal]) {
    for (const shown of [true, false]) assert.notEqual(openingStep(os, shown), 'show_settings_sheet');
    assert.notEqual(afterAllow(os), 'show_settings_sheet');
  }
});
