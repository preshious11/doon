const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const checks = load('supabase/functions/run-pipeline/ai-close-checks.ts');
const { checkGeneratedText } = load('supabase/functions/run-pipeline/ai-safety.ts', { './ai-close-checks.ts': checks, './ai-checks.ts': load('supabase/functions/run-pipeline/ai-checks.ts') });

const facts = {
  asset: 'ETHFI/USDT (Ether.fi)',
  direction: 'sell',
  timeframe: '1-hour',
  levels: { entry: '0.4580', stop: '0.4700', tp1: '0.4460', tp2: '0.4340', tp3: '0.4220' },
  what_happened_in_order: [
    { step: 'entry_reached', price: '0.4580', hours_after_publish: 1.9 },
    { step: 'tp1_hit', price: '0.4460', hours_after_publish: 4.2 },
    { step: 'stopped', price: '0.4700', hours_after_publish: 9.5 },
  ],
  final: 'stopped out',
  highest_target_reached: 1,
  result_in_R: 0.0,
};

const good =
  'The price reached the entry level of 0.4580 about two hours after the signal was published. It then hit the first target at 0.4460 before turning back to the stop level at 0.4700. The result counts at the first target: 1R.';

const check = (text, f = facts) => checkGeneratedText(text, f, 'close');
const reasonOf = (text, f) => {
  const result = check(text, f);
  return result.ok ? null : result.reason;
};

test('a plain account of what happened up to the close is accepted', () => {
  assert.equal(check(good).ok, true);
});

test('a statement about the price after the close is rejected', () => {
  const text = good + ' The price has since fallen further and now trades below the entry level.';
  assert.match(reasonOf(text), /after the close/);
  assert.match(reasonOf(good + ' Afterwards the market moved sideways for weeks.'), /after the close/);
  assert.match(reasonOf(good + ' Today the price is quiet.'), /after the close/);
});

test('a level that is not in the facts is rejected', () => {
  assert.match(reasonOf(good + ' It turned back at the support zone near the entry.'), /not in the facts/);
  assert.match(reasonOf(good + ' The stop was moved to breakeven after the first target.'), /not in the facts/);
});

test('a fourth target does not exist', () => {
  assert.match(reasonOf(good.replace('first target', 'fourth target')), /does not exist|not in the facts/);
  assert.match(reasonOf(good + ' It missed TP4 by a wide margin.'), /does not exist/);
});

test('a number that is not in the facts is rejected', () => {
  assert.match(reasonOf(good.replace('0.4580', '0.4575')), /number not in the facts/);
});

test('claiming a target that was not reached is rejected', () => {
  const text =
    'The price reached the entry level of 0.4580 about two hours after the signal was published. It then hit the first, second and third targets before the trade closed with a result of 0R.';
  assert.match(reasonOf(text), /target 3 was reached|number not in the facts/);
});

test('a close text for a signal that reached its last target may name all three targets', () => {
  const all = {
    ...facts,
    final: 'reached the last target',
    highest_target_reached: 3,
    result_in_R: 3,
    what_happened_in_order: [
      { step: 'entry_reached', price: '0.4580', hours_after_publish: 1.9 },
      { step: 'tp3_hit', price: '0.4220', hours_after_publish: 12.5 },
    ],
  };
  const text = 'The price reached the entry level of 0.4580, then moved down to hit the first, second and third targets in sequence. The trade closed at the last target for a result of 3R.';
  assert.equal(check(text, all).ok, true, JSON.stringify(check(text, all)));
});

test('the earlier generic rules still apply to close texts', () => {
  assert.match(reasonOf(good + '!'), /exclamation/);
  assert.match(reasonOf('Too short.'), /too short/);
});
