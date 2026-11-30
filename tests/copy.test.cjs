const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const rows = require('../scripts/copy-source.cjs');
const { resolveCopy } = load('src/lib/copy-core.ts');


test('every key is unique', () => {
  const keys = rows.map((r) => r.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('no text is longer than its limit', () => {
  for (const r of rows) assert.ok(r.text.length <= r.max, `${r.key} is ${r.text.length} characters, limit ${r.max}: ${r.text}`);
});

test('typography: no double spaces, no leading or trailing space, no dash made from a hyphen', () => {
  for (const r of rows) {
    assert.ok(!/ {2,}/.test(r.text), `${r.key}: double space`);
    assert.equal(r.text, r.text.trim(), `${r.key}: leading or trailing space`);
    assert.ok(!/ - | -- /.test(r.text), `${r.key}: hyphen used as a dash`);
  }
});

test('the notification permission sheet uses exactly the agreed wording', () => {
  const get = (k) => rows.find((r) => r.key === k).text;
  assert.equal(get('notifications.permission.title'), 'Doon would like to send you notifications');
  assert.equal(get('notifications.permission.allow'), 'Allow');
  assert.equal(get('notifications.permission.deny'), 'Don’t allow');
});

const defaults = { 'a.title': 'Bundled title', 'a.body': 'Bundled body, {name}.' };

test('copy lookup: backend first, then the phone cache, then the bundled text, then the key', () => {
  assert.equal(resolveCopy('a.title', { remote: { 'a.title': 'From backend' }, cached: { 'a.title': 'From cache' }, defaults }), 'From backend');
  assert.equal(resolveCopy('a.title', { cached: { 'a.title': 'From cache' }, defaults }), 'From cache');
  assert.equal(resolveCopy('a.title', { defaults }), 'Bundled title');
  assert.equal(resolveCopy('missing.key', { defaults }), 'missing.key');
});

test('copy lookup works offline on a first launch (nothing fetched, nothing cached)', () => {
  assert.equal(resolveCopy('a.body', { remote: undefined, cached: undefined, defaults }, { name: 'Ada' }), 'Bundled body, Ada.');
});

test('placeholders that are not supplied are left as they are', () => {
  assert.equal(resolveCopy('a.body', { defaults }, {}), 'Bundled body, {name}.');
});
