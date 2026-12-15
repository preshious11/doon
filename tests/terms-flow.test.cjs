const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('./helpers.cjs');

const t = load('src/lib/terms.ts');
const read = (p) => fs.readFileSync(p, 'utf8');

test('declining a new provider sign-up removes only that new account; declining as an existing person never deletes', () => {
  assert.equal(t.declineAction('new'), 'delete_account');
  assert.equal(t.declineAction('returning'), 'sign_out');
  assert.equal(t.declineAction('none'), 'sign_out');
});

test('email sign-up: the account is created only inside Accept, never when the form is submitted or on Decline', () => {
  const screen = read('src/app/sign-up.tsx');
  assert.equal((screen.match(/await signUp\(/g) || []).length, 1, 'signUp is called exactly once');
  const accept = screen.slice(screen.indexOf('const accept = async'), screen.indexOf('return (', screen.indexOf('const accept = async')));
  assert.ok(accept.includes('signUp(email.trim(), password, version)'), 'the version that was shown goes with the sign-up');
  const submit = screen.slice(screen.indexOf('const submit = () =>'), screen.indexOf('const accept = async'));
  assert.ok(!submit.includes('signUp('), 'submitting the form creates nothing');
  assert.ok(submit.includes('setAgreeOpen(true)'), 'submitting the form opens the agreement');
  const decline = screen.slice(screen.indexOf('onDecline={'), screen.indexOf('/>', screen.indexOf('onDecline={')));
  assert.ok(!decline.includes('signUp') && decline.includes('setDeclined(true)'), 'Decline only closes the modal and shows the line');
  assert.ok(screen.includes("t('legal.declined.signUp')"), 'one plain line says the account needs acceptance');
});

test('the accepted version goes into the account metadata and nothing else writes the acceptance', () => {
  const auth = read('src/state/auth-context.tsx');
  assert.ok(/options: termsVersion \? \{ data: \{ terms_version: termsVersion \} \} : undefined/.test(auth));
  for (const f of ['src/app/sign-up.tsx', 'src/components/terms-agreement.tsx', 'src/components/terms-modal.tsx']) {
    assert.ok(!/terms_accepted_at|terms_version['"]?\s*:/.test(read(f).replace(/terms_version: termsVersion/g, '')), `${f} must not write the acceptance columns`);
  }
});

test('normal sign-in never shows the agreement', () => {
  const signIn = read('src/app/sign-in.tsx');
  assert.ok(!/TermsModal|TermsAgreement|accept_terms/.test(signIn));
  assert.ok(signIn.includes('<LegalLine action="signIn" />'), 'sign-in carries the one line');
  assert.equal(t.termsGateMode('2026-11-24', '2026-11-24', new Date(Date.now() - 5000).toISOString()), 'none');
});

test('sign-up and sign-in carry the line with links to read-only documents', () => {
  assert.ok(read('src/app/sign-up.tsx').includes('<LegalLine action="signUp" />'));
  const line = read('src/components/legal-line.tsx');
  assert.ok(line.includes("router.push('/terms')") && line.includes("router.push('/privacy')"));
  const doc = read('src/components/legal-screen.tsx');
  assert.ok(!/Accept|accept_terms/.test(doc), 'the reading view has no Accept');
});

test('the gate: new provider accounts see the agreement as a sign-up, existing people see it once, both store the version through accept_terms', () => {
  const gate = read('src/components/terms-gate.tsx');
  assert.ok(gate.includes("mode === 'new' ? 'signUp' : 'returning'"));
  assert.ok(read('src/lib/terms-session.ts').includes("supabase.rpc('accept_terms', { p_version: version })"));
  assert.ok(gate.includes('declineAction(mode)'));
});

test('the agreement view: Accept needs the end of the text, with the hint and large-font safe layout', () => {
  const view = read('src/components/terms-agreement.tsx');
  assert.ok(view.includes('acceptEnabled(metrics)'));
  assert.ok(view.includes("t('legal.scrollHint')"));
  assert.ok(view.includes('accessibilityLiveRegion="polite"'), 'screen readers hear the hint');
  assert.ok(view.includes('disabled={!enabled || busy}'));
});

test('all the wording is in app_copy (no sentence is typed in the components)', () => {
  for (const f of ['src/components/terms-agreement.tsx', 'src/components/terms-modal.tsx', 'src/components/legal-line.tsx', 'src/components/terms-gate.tsx']) {
    const text = read(f);
    assert.ok(!/>\s*[A-Z][a-z]+ [a-z]+[^<{]*</.test(text.replace(/\{[^}]*\}/g, '')), `${f} has typed wording`);
  }
  const copy = require('../scripts/copy-source-legal.cjs');
  for (const key of ['legal.line.signUp', 'legal.line.signIn', 'legal.accept', 'legal.decline', 'legal.scrollHint', 'legal.declined.signUp']) {
    assert.ok(copy.some((r) => r.key === key), `${key} is defined`);
  }
  const line = copy.find((r) => r.key === 'legal.line.signUp').text;
  assert.equal(line, "By clicking Sign up, you agree to Doon's {terms} and {privacy}.");
});
