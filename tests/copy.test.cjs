const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const rows = require('../scripts/copy-source.cjs');
const { resolveCopy } = load('src/lib/copy-core.ts');

const BANNED = ['unlock', 'empower', 'seamless', 'journey', 'stay informed', 'never miss', 'harness', 'leverage', 'elevate', 'discover', 'curated', 'personalized experience', 'personalised experience', 'oops'];

test('every key is unique', () => {
  const keys = rows.map((r) => r.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('no text is longer than its limit', () => {
  for (const r of rows) assert.ok(r.text.length <= r.max, `${r.key} is ${r.text.length} characters, limit ${r.max}: ${r.text}`);
});

test('limits follow the rules: headlines under 40, buttons under 20, sheet titles under 50, empty-state lines under 90', () => {
  for (const r of rows) {
    if (/\.(title)$/.test(r.key) && !/(sheet|permission|off|deleteAccount)/.test(r.key)) assert.ok(r.max <= 40, `${r.key} limit ${r.max}`);
    if (/\.(button|action|open|later|allow|deny)$/.test(r.key)) assert.ok(r.max <= 20, `${r.key} limit ${r.max}`);
    if (/(Account|permission|off)\.title$|^notifications\.(permission|off)\.title$|^deleteAccount\.title$|^verified\.title$/.test(r.key)) assert.ok(r.max <= 50, `${r.key} limit ${r.max}`);
    if (/(body|subtitle|caption|note|Empty|chartMissing)$/.test(r.key)) assert.ok(r.max <= 90, `${r.key} limit ${r.max}`);
  }
});

test('typography: no double spaces, no leading or trailing space, curly quotes only, no dash made from a hyphen', () => {
  for (const r of rows) {
    assert.ok(!/ {2,}/.test(r.text), `${r.key}: double space`);
    assert.equal(r.text, r.text.trim(), `${r.key}: leading or trailing space`);
    assert.ok(!/['"]/.test(r.text), `${r.key}: straight quote, use ’ “ ”`);
    assert.ok(!/ - | -- /.test(r.text), `${r.key}: hyphen used as a dash`);
  }
});

test('tone: no exclamation marks, no emoji, none of the banned marketing words, sentence case', () => {
  for (const r of rows) {
    assert.ok(!r.text.includes('!'), `${r.key}: exclamation mark`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(r.text), `${r.key}: emoji`);
    const lower = r.text.toLowerCase();
    for (const word of BANNED) assert.ok(!lower.includes(word), `${r.key}: contains "${word}"`);
    assert.ok(/^[A-Z0-9“]/.test(r.text), `${r.key}: should start with a capital`);
    const words = r.text.split(' ');
    const title = words.slice(1).filter((w) => /^[A-Z][a-z]/.test(w)).length >= 3;
    assert.ok(!title, `${r.key}: looks like Title Case, use sentence case`);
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
