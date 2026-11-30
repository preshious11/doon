const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const m = load('src/lib/support-mail.ts', {});

test('the row shows only when support_email is set to a real address', () => {
  assert.equal(m.supportEmail([{ key: 'support_email', value: 'help@example.com' }]), 'help@example.com');
  assert.equal(m.supportEmail([{ key: 'support_email', value: '  help@example.com ' }]), 'help@example.com');
  assert.equal(m.supportEmail([]), null, 'not set: the row is hidden');
  assert.equal(m.supportEmail([{ key: 'support_email', value: '' }]), null);
  assert.equal(m.supportEmail([{ key: 'support_email', value: 'not an email' }]), null);
  assert.equal(m.supportEmail([{ key: 'support_email', value: 'a@b.com?cc=evil@x.com' }]), null, 'no extra mail headers can be smuggled in');
  assert.equal(m.supportEmail([{ key: 'other', value: 'help@example.com' }]), null);
});

test('the message carries the app version and an anonymous id, and nothing else', () => {
  const url = m.supportMailUrl('help@example.com', { version: '1.0.0', instanceId: 'abc123', subject: 'Doon support', intro: 'Write your message above this line.' });
  assert.ok(url.startsWith('mailto:help@example.com?subject=Doon%20support&body='));
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.match(body, /App version: 1\.0\.0/);
  assert.match(body, /App instance: abc123/);
  assert.ok(!/@/.test(body), 'no email address in the body');
});

test('the instance id is sixteen hex characters and changes between installs', () => {
  const a = m.newInstanceId();
  const b = m.newInstanceId();
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(a, b);
  assert.equal(m.newInstanceId(() => 0), '0000000000000000');
});
