const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const edge = 'supabase/functions/run-pipeline/';
const checks = load(edge + 'ai-checks.ts');
const closeChecks = load(edge + 'ai-close-checks.ts');
const { checkGeneratedText } = load(edge + 'ai-safety.ts', { './ai-close-checks.ts': closeChecks, './ai-checks.ts': checks });
const facts = load(edge + 'ai-facts.ts');
const schedule = load(edge + 'ai-schedule.ts');

const sell = {
  asset: 'EUR/GBP (Euro / Pound)',
  direction: 'sell',
  timeframe: '4-hour',
  levels: { entry: '0.83482', stop: '0.83652', tp1: '0.83312', tp2: '0.83142', tp3: '0.82972' },
  reward_to_risk: { tp1: '1', tp2: '2', tp3: '3' },
  derived: { stop_distance_percent: '0.2' },
  measured: { ema20: '0.8349', ema50: '0.8352', ema50_direction: 'falling' },
  mentionable: ['EMA 20', 'EMA 50', 'moving average', 'average', 'ATR', 'trend'],
};
const good =
  'On the 4-hour chart of EUR/GBP, the short average has dropped under the longer one, and the longer one is falling. That is why this idea sells at 0.83482. It is treated as wrong if the price closes back over the longer average or reaches the stop at 0.83652.';
const run = (text, f = sell, ctx = {}) => checkGeneratedText(text, f, 'explanation', ctx);
const reason = (text, f, ctx) => {
  const r = run(text, f, ctx);
  return r.ok ? null : r.reason;
};

test('a plain description of what the chart did passes', () => {
  assert.equal(run(good).ok, true, JSON.stringify(run(good)));
});

test('the stock phrase and every forward-looking claim are rejected', () => {
  for (const phrase of [
    'Traders often watch this as a sign that momentum may be shifting.',
    'This signals potential downward movement.',
    'It could indicate a change ahead.',
    'This may signal a turn.',
    'Price is likely to fall.',
    'It looks bearish.',
    'One side is taking control.',
    'A reversal may follow.',
  ]) {
    assert.match(reason(good + ' ' + phrase), /forward-looking|banned|hypothetical/, phrase);
  }
});

test('an explanation must not start with an indicator name', () => {
  for (const start of ['The EMA 20 has dropped under the EMA 50.', 'EMA 20 has dropped under EMA 50.', 'ATR is small here.', 'The moving average fell.']) {
    assert.equal(reason(start + ' ' + good.replace('On the 4-hour chart of EUR/GBP, the short average', 'the short average')), 'starts with an indicator name', start);
  }
});

test('an explanation must not start like a recent text for the same rule', () => {
  assert.equal(reason(good, sell, { recentTexts: ['On the 4-hour chart, a different thing happened.'] }), 'starts the same way as a recent text');
  assert.equal(reason(good, sell, { recentTexts: ['A different opening for another signal.'] }), null);
});

test('an explanation must use a detail from its own signal', () => {
  const generic =
    'The short average has dropped under the longer one, and the longer one is falling. That is why this idea sells at 0.83482. It is treated as wrong if the price closes back over the longer average or reaches the stop at 0.83652.';
  assert.match(reason(generic), /uses no detail/);
  assert.equal(reason(generic.replace('The short average', 'EUR/GBP has seen the short average')), null, 'the asset is a detail');
  assert.equal(reason(generic.replace('That is why', 'The stop is 0.2% from the entry. That is why')), null, 'the stop size in percent is a detail');
  assert.equal(reason(generic.replace('That is why', 'The second target pays 2R. That is why')), null, 'the risk to reward is a detail');
});

test('the stop size in percent is accepted only when it is the measured one', () => {
  assert.match(reason(good + ' The stop is 0.7% away.'), /number not in the facts/);
  assert.equal(reason(good + ' The stop is 0.2% away.'), null);
});

test('the derived stop size is worked out from the levels', () => {
  const out = facts.withDerivedFacts({ levels: { entry: '100', stop: '103' } });
  assert.equal(out.derived.stop_distance_percent, '3');
  assert.equal(facts.withDerivedFacts({ levels: { entry: '1679.36', stop: '1653.7016' } }).derived.stop_distance_percent, '1.53');
  assert.equal(facts.withDerivedFacts({}).derived, undefined, 'no levels, nothing derived');
});

// ---- close texts ------------------------------------------------------------------------------------------------------------------
const mixed = {
  asset: 'VET/USDT (VeChain)',
  direction: 'buy',
  timeframe: '4-hour',
  levels: { entry: '0.004895', stop: '0.0047097', tp1: '0.0050803', tp2: '0.0052657', tp3: '0.005451' },
  what_happened_in_order: [
    { step: 'the entry was reached', price: '0.004895', when: 'about half a day after publication' },
    { step: 'the first target was reached', price: '0.0050803', when: 'about half a day after the entry was reached' },
    { step: 'the stop was hit', price: '0.0047097', when: 'about a day after the first target was reached' },
  ],
  final: 'stopped out',
  highest_target_reached: 1,
  result: '1R',
  how_the_result_was_counted: 'The first target was reached first, and then the price fell back to the stop. The result counts at the first target: 1R.',
};
const closeGood =
  'The first target was reached, then the price fell to the stop at 0.0047097. The result counts at the first target: 1R. The entry was reached about half a day after publication, at 0.004895.';
const closeRun = (text, f = mixed, ctx = {}) => checkGeneratedText(text, f, 'close', ctx);
const closeReason = (text, f, ctx) => {
  const r = closeRun(text, f, ctx);
  return r.ok ? null : r.reason;
};

test('a signal that reached a target and then the stop must say how the result was counted', () => {
  assert.equal(closeReason(closeGood), null);
  assert.match(closeReason(closeGood.replace('The result counts at the first target: 1R.', 'The result is 1R.')), /how the result was counted/);
  assert.match(closeReason(closeGood.replace('The result counts at the first target: 1R.', 'The trade lost, resulting in 1R.')), /how the result was counted/);
});

test('a signal that expired after a target must say it too, and "expired at" a price is rejected', () => {
  const expired = { ...mixed, final: 'expired', price_when_time_ran_out: '0.004700' };
  const text = 'The first target was reached, then the time ran out. The result counts at the first target: 1R. The price was 0.004700 when the time ran out, about half a day after publication.';
  assert.equal(closeReason(text, expired), null, closeReason(text, expired));
  assert.match(closeReason(text.replace('The price was 0.004700 when the time ran out', 'It expired at 0.004700'), expired), /expired at/);
  assert.match(closeReason('The first target was reached and the time ran out at 0.004700, about half a day after publication. Result: 1R.', expired), /how the result was counted/);
});

test('a plain stop with no target needs no counting sentence', () => {
  const plain = { ...mixed, highest_target_reached: 0, result: '−1R', what_happened_in_order: mixed.what_happened_in_order.filter((s) => !/first target/.test(s.step)) };
  const text = 'The entry was reached about half a day after publication, at 0.004895, and the stop at 0.0047097 was hit about a day after the entry was reached. The result is −1R.';
  assert.equal(closeReason(text, plain), null, closeReason(text, plain));
});

test('the asset name starts at most one close text in five', () => {
  const withAsset = 'VET/USDT reached the first target, then fell to the stop. The result counts at the first target: 1R. The entry was reached about half a day after publication.';
  assert.equal(closeReason(withAsset, mixed, { recentTexts: ['The entry was reached late.', 'The stop was hit.', 'A target came first.', 'The price rose.'] }), null);
  assert.match(closeReason(withAsset, mixed, { recentTexts: ['The entry was reached late.', 'VET/USDT hit the stop.', 'A target came first.', 'The price rose.'] }), /starts with the asset name/);
  assert.match(closeReason(withAsset, mixed, { recentTexts: ['VET reached the entry.'] }), /starts with the asset name/);
});

test('close facts: each step says how long after the step before it, and say how the result was counted', () => {
  const row = {
    direction: 'buy', timeframe: '4h', entry_price: 0.004895, stop_loss: 0.0047097, tp1: 0.0050803, tp2: 0.0052657, tp3: 0.005451,
    status: 'stopped', highest_tp: 1, result_r: '1.00', published_at: '2026-11-26T15:35:05Z', closed_at: '2026-11-28T20:00:00Z',
  };
  const events = [
    { kind: 'published', price: 0.004895, occurred_at: '2026-11-26T15:35:05Z' },
    { kind: 'entry_reached', price: 0.004895, occurred_at: '2026-11-27T04:00:00Z' },
    { kind: 'tp1_hit', price: 0.0050803, occurred_at: '2026-11-27T16:00:00Z' },
    { kind: 'stopped', price: 0.0047097, occurred_at: '2026-11-28T20:00:00Z' },
  ];
  const f = facts.buildCloseFacts(row, events, { symbol: 'VET/USDT', name: 'VeChain', price_decimals: 5 });
  assert.equal(f.what_happened_in_order.map((s) => s.when).join(' | '), 'about half a day after publication | about half a day after the entry was reached | about a day after the first target was reached');
  assert.equal(f.what_happened_in_order[0].price, '0.004895', 'a small price keeps its digits');
  assert.equal(f.levels.stop, '0.0047097');
  assert.equal(f.how_the_result_was_counted, 'The first target was reached first, and then the price fell back to the stop. The result counts at the first target: 1R.');
  assert.equal(f.result, '1R');
});

test('close facts: a signal that expired after a target gives the price when the time ran out, and a clean stop says so', () => {
  const base = { direction: 'sell', timeframe: '1h', entry_price: 0.000969, stop_loss: 0.0010094, tp1: 0.0009286, tp2: 0.0008882, tp3: 0.0008478, published_at: '2026-11-28T00:10:04Z' };
  const expired = facts.buildCloseFacts(
    { ...base, status: 'expired', highest_tp: 1, result_r: '1.00', closed_at: '2026-11-28T20:10:08Z' },
    [{ kind: 'expired', price: 0.000912, occurred_at: '2026-11-28T20:10:08Z' }],
    { symbol: 'ONE/USDT', name: 'Harmony', price_decimals: 5 },
  );
  assert.equal(expired.price_when_time_ran_out, '0.000912');
  assert.match(expired.how_the_result_was_counted, /time then ran out\. The result counts at the first target: 1R/);
  const stopped = facts.buildCloseFacts(
    { ...base, status: 'stopped', highest_tp: 0, result_r: '-1.00', closed_at: '2026-11-28T05:00:00Z' },
    [{ kind: 'stopped', price: 0.0010094, occurred_at: '2026-11-28T05:00:00Z' }],
    { symbol: 'ONE/USDT', name: 'Harmony', price_decimals: 5 },
  );
  assert.equal(stopped.how_the_result_was_counted, 'The stop was hit before any target. The result is −1R.');
});

test('small prices keep five significant digits and trailing zeros are dropped', () => {
  assert.equal(facts.formatPrice(0.000969, 5), '0.000969');
  assert.equal(facts.formatPrice(0.0009286, 5), '0.0009286');
  assert.equal(facts.formatPrice(1679.36, 2), '1679.36');
  assert.equal(facts.formatPrice(0.108, 3), '0.108');
  assert.equal(facts.formatPrice(159.69279, 3), '159.693');
  assert.equal(facts.formatPrice(100, 2), '100.00');
  assert.equal(facts.formatPrice(null, 2), null);
});

// ---- the provider is not the text ---------------------------------------------------------------------------------------------------
test('a provider problem waits longer each time and never counts as a failed attempt', () => {
  assert.equal([0, 1, 2, 3, 4, 5, 9].map(schedule.providerBackoffMinutes).join(','), '10,20,40,80,120,120,120');
  assert.equal(schedule.isProviderProblem('provider: gemini HTTP 429'), true);
  assert.equal(schedule.isProviderProblem('forward-looking wording: "potential"'), false);
  assert.equal(schedule.trailingProviderProblems(['x', 'provider: a', 'provider: b']), 2);
  assert.equal(schedule.trailingProviderProblems(['provider: a', 'x']), 0);
});

test('the pipeline code does not turn a provider problem into a failed attempt or a give-up', () => {
  const fs = require('node:fs');
  const code = fs.readFileSync(edge + 'ai-text.ts', 'utf8');
  assert.ok(!code.includes('AI unavailable'), 'a provider problem is no longer recorded as a failure');
  assert.ok(code.includes('wait(answer.problem'), 'a provider problem waits instead');
  assert.ok(code.includes('CLOSE_TEXT_HOURS'), 'close texts only for signals closed in the last 48 hours');
});

test('priority: new explanations, then close texts, then a small share of backlog', () => {
  assert.ok(schedule.NEW_PER_RUN > schedule.RETRIES_PER_RUN);
  assert.equal(schedule.RETRIES_PER_RUN, 1);
  assert.equal(schedule.CLOSE_TEXT_HOURS, 48);
});
