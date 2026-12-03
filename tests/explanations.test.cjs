const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('./helpers.cjs');

const edge = 'supabase/functions/run-pipeline/';
const checks = load(edge + 'ai-checks.ts');
const closeChecks = load(edge + 'ai-close-checks.ts');
const { checkGeneratedText } = load(edge + 'ai-safety.ts', { './ai-close-checks.ts': closeChecks, './ai-checks.ts': checks });
const schedule = load(edge + 'ai-schedule.ts');
const edgeFacts = load(edge + 'ai-facts.ts');
const factLinesModule = load('src/lib/fact-lines.ts');
const closeLine = load('src/lib/close-line.ts');

// The copy the app ships with, so the lines can be checked as they would appear.
const copyRows = [...require('../scripts/copy-source-explain.cjs'), ...require('../scripts/copy-source-prelive.cjs')];
const t = (key, vars = {}) => (copyRows.find((r) => r.key === key) || { text: key }).text.replace(/\{(\w+)\}/g, (w, n) => (n in vars ? String(vars[n]) : w));

const facts = {
  asset: 'SOL/USDT (Solana)',
  market: 'crypto',
  direction: 'sell',
  timeframe: '1-hour',
  rule: 'breakout',
  levels: { entry: '100', stop: '103', tp1: '97', tp2: '94', tp3: '91' },
  distance_entry_to_stop: '3',
  derived: { stop_distance_percent: '3' },
  reward_to_risk: { tp1: '1', tp2: '2', tp3: '3' },
  atr14: '2',
  measured: { close: '100', prior_20_candle_low: '101.5', prior_20_candle_high: '103', candle_range: '1', candle_range_in_atr: '0.5', ema50: '105.2', ema50_direction: 'falling', close_vs_ema50: 'below' },
  mentionable: ['20-candle high', '20-candle low', 'highest high', 'lowest low', 'ATR', 'range', 'trend', 'EMA 50', 'moving average', 'average'],
};

const good =
  'SOL/USDT closed below the lowest low of the previous 20 candles on the 1-hour chart, at 100, while the 50-candle moving average, the average closing price over 50 candles, is falling. The idea sells on that move: the entry is 100 and the stop is 103, which is where this idea is treated as wrong. The stop sits 3% above the entry.';
const check = (text, f = facts, kind = 'explanation', ctx) => checkGeneratedText(text, f, kind, ctx);
const why = (text, f, kind, ctx) => {
  const r = check(text, f, kind, ctx);
  return r.ok ? null : r.reason;
};

// ---- the checks in (d) -----------------------------------------------------------------------------------------------------------
test('a clean explanation passes', () => {
  assert.equal(check(good).ok, true, JSON.stringify(check(good)));
});

test('every number must appear in the facts', () => {
  assert.match(why(good.replace('at 100,', 'at 100.7,')), /number not in the facts/);
});

test('the direction must match the signal', () => {
  assert.match(why(good.replace('the entry is 100', 'you could buy at 100')), /direction/);
});

test('the timeframe must match the signal', () => {
  assert.match(why(good.replace('1-hour chart', '4-hour chart')), /timeframe/);
  assert.match(why(good.replace('1-hour chart', 'daily chart')), /timeframe/);
});

test('levels must be the signal\'s own, not swapped', () => {
  assert.match(why(good.replace('the stop is 103', 'the stop is 94')), /level does not match/);
  assert.match(why(good.replace('the entry is 100', 'the entry is 103')), /level does not match/);
});

test('an indicator or pattern that is not in the facts cannot be mentioned', () => {
  assert.match(why(good + ' The RSI also looked stretched.'), /not in the facts/);
  assert.match(why(good + ' Volume rose on the candle.'), /not in the facts/);
  assert.match(why(good + ' It formed a head and shoulders.'), /not in the facts/);
  assert.match(why(good + ' This sits near support.'), /not in the facts/);
});

test('the banned phrases are rejected', () => {
  for (const phrase of ['guaranteed to work. You should', 'It will reach the target. Stay tuned']) assert.ok(why(good + ' ' + phrase), phrase);
  assert.match(why(good.replace('The idea sells', "It's important to note that the idea sells")), /banned phrase/);
});

test('hypothetical wording is rejected', () => {
  assert.match(why(good + ' It would have failed if the price had risen.'), /hypothetical/);
  assert.match(why(good + ' This could have been a good entry.'), /hypothetical/);
  assert.match(why(good + ' The stop might have been hit.'), /hypothetical/);
});

test('no markdown, no emoji, no exclamation marks', () => {
  assert.match(why(good + ' **Note**'), /markdown/);
  assert.match(why(good + ' \u{1F4C8}'), /emoji/);
  assert.match(why(good + '!'), /exclamation/);
});

test('an explanation has 2 to 4 sentences', () => {
  assert.match(why('SOL/USDT closed below the lowest low of the previous 20 candles on the 1-hour chart, at 100, with a stop at 103 and a stop reason that is stated in a single sentence only.'), /fewer than 2/);
  assert.match(why(good + ' One more sentence here. And another one here. And a last one.'), /more than 4/);
});

test('a result is not described for a signal that has not traded', () => {
  assert.match(why(good + ' It gained 3R.'), /result/);
});

// ---- the style rules in (f) ------------------------------------------------------------------------------------------------------
const closeFacts = {
  asset: 'ETHFI/USDT (Ether.fi)',
  direction: 'sell',
  timeframe: '1-hour',
  levels: { entry: '0.4580', stop: '0.4700', tp1: '0.4460', tp2: '0.4340', tp3: '0.4220' },
  what_happened_in_order: [
    { step: 'the entry was reached', price: '0.4580', when: 'about two hours after publication' },
    { step: 'the first target was reached', price: '0.4460', when: 'about two hours after the entry was reached' },
    { step: 'the stop was hit', price: '0.4700', when: 'about eight hours after the first target was reached' },
  ],
  final: 'stopped out',
  highest_target_reached: 1,
  result: '1R',
  how_the_result_was_counted: 'The first target was reached first, and then the price fell back to the stop. The result counts at the first target: 1R.',
  total_time_from_publication_to_close: 'about half a day',
};
const closeGood = 'The entry was reached about two hours after publication, at 0.4580. The first target, 0.4460, followed about two hours after the entry was reached, and the stop at 0.4700 was hit about eight hours after the first target was reached. The result counts at the first target: 1R.';
const closeWhy = (text, ctx, f = closeFacts) => why(text, f, 'close', ctx);

test('a close text in the new style passes', () => {
  assert.equal(check(closeGood, closeFacts, 'close').ok, true, JSON.stringify(check(closeGood, closeFacts, 'close')));
});

test('results are written 3R and −1R: no space before R, a real minus sign, never a hyphen', () => {
  assert.match(closeWhy(closeGood.replace('1R', '3 R')), /space before R/);
  assert.match(closeWhy(closeGood.replace('counts at the first target: 1R.', 'counts at the first target: -1R.')), /minus sign/);
  assert.equal(check(closeGood.replace('1R', '−1R'), { ...closeFacts, result: '−1R' }, 'close').ok, true);
});

test('the word "position" is not used', () => {
  assert.match(closeWhy(closeGood.replace('The entry was reached', 'The position opened')), /position/);
});

test('not more than one text in five starts with "The price"', () => {
  const opening = closeGood.replace('The entry was reached about two hours', 'The price reached the entry about two hours');
  assert.equal(check(opening, closeFacts, 'close', { recentTexts: ['The entry came late.', 'It stopped out.'] }).ok, true);
  assert.match(closeWhy(opening, { recentTexts: ['The price hit the stop.', 'It stopped out.'] }), /The price/);
});

test('no hypothetical wording and nothing after the close in a close text', () => {
  assert.match(closeWhy(closeGood + ' This setup would have failed if the price had risen.'), /hypothetical/);
  assert.match(closeWhy(closeGood + ' The price has since fallen further.'), /after the close/);
});

test('durations come as ready words, so numbers the facts do not hold are rejected', () => {
  assert.match(closeWhy(closeGood.replace('about eight hours', 'about 11 hours')), /number not in the facts/);
  assert.match(closeWhy(closeGood.replace('about eight hours', 'about nine hours')), /number not in the facts/);
});

test('durations in the facts are ready words', () => {
  assert.equal(edgeFacts.durationWords(0.3), 'less than an hour');
  assert.equal(edgeFacts.durationWords(1), 'about an hour');
  assert.equal(edgeFacts.durationWords(2.1), 'about two hours');
  assert.equal(edgeFacts.durationWords(12), 'about half a day');
  assert.equal(edgeFacts.durationWords(26), 'about a day');
  assert.equal(edgeFacts.durationWords(50), 'about two days');
});

test('results are formatted the same way in the pipeline and in the app', () => {
  for (const r of [3, -1, 0, 2.98, -0.5, 1.004, -0.004]) assert.equal(edgeFacts.formatR(r), closeLine.formatR(r), String(r));
  assert.equal(closeLine.formatR(3), '3R');
  assert.equal(closeLine.formatR(-1), '−1R');
  assert.equal(closeLine.formatR(2.98), '2.98R');
});

// ---- the retry schedule and the caps in (e) --------------------------------------------------------------------------------------
test('retries come at 5, 15, 30 and 60 minutes, then every hour', () => {
  const anchor = new Date('2026-11-28T10:00:00Z');
  const early = new Date('2026-11-28T10:00:01Z');
  const at = (attempts) => (schedule.nextRetryAt(anchor, attempts, early).getTime() - anchor.getTime()) / 60000;
  assert.equal([1, 2, 3, 4, 5, 6, 7].map(at).join(','), '5,15,30,60,120,180,240');
});

test('a retry that is already overdue is due now, never in the past', () => {
  const anchor = new Date('2026-11-28T10:00:00Z');
  const late = new Date('2026-11-28T13:00:00Z');
  assert.equal(schedule.nextRetryAt(anchor, 1, late).getTime(), late.getTime());
});

test('tries stop 24 hours after publication', () => {
  const anchor = new Date('2026-11-28T10:00:00Z');
  assert.equal(schedule.shouldGiveUp(anchor, new Date('2026-11-29T09:59:59Z')), false);
  assert.equal(schedule.shouldGiveUp(anchor, new Date('2026-11-29T10:00:00Z')), true);
});

test('new signals are served first and retries never starve them', () => {
  const b = (n, r) => { const x = schedule.budgetFor(n, r); return `${x.fresh}/${x.retry}`; };
  assert.equal(b(5, 10), '3/1');
  assert.equal(b(0, 10), '0/3');
  assert.equal(b(1, 1), '1/1');
  assert.equal(b(4, 0), '3/0');
  assert.ok(schedule.budgetFor(9, 9).fresh >= schedule.budgetFor(9, 9).retry);
});

test('the newest open signals are tried first', () => {
  const rows = [{ id: 'a', published_at: '2026-11-28T08:00:00Z' }, { id: 'b', published_at: '2026-11-28T10:00:00Z' }, { id: 'c', created_at: '2026-11-28T09:00:00Z' }];
  assert.equal(schedule.newestFirst(rows).map((r) => r.id).join(','), 'b,c,a');
});

// ---- facts lines, the replacement and the caption in (e) and (j) -----------------------------------------------------------------
test('facts lines state only measured values, and they match the signal\'s own levels', () => {
  const lines = factLinesModule.factLines(facts, t);
  assert.ok(lines.length >= 5);
  const text = lines.join(' ');
  for (const value of [facts.levels.entry, facts.levels.stop, facts.levels.tp1, facts.levels.tp2, facts.levels.tp3, facts.distance_entry_to_stop, facts.atr14]) assert.ok(text.includes(value), `${value} is stated`);
  assert.ok(text.includes('lowest low of the previous 20 candles'), 'the rule that fired is stated');
  const allowed = new Set(JSON.stringify(facts).match(/\d[\d.]*/g).map(Number));
  for (const n of text.match(/\d[\d.]*\d|\d/g)) assert.ok(allowed.has(Number(n)) || [1, 2, 3, 20, 14, 50].includes(Number(n)), `${n} is a measured value or a fixed rule number`);
  assert.ok(!/\b(suggests?|signals?|indicates?|likely|momentum|bullish|bearish|strong|weak|opportunity)\b/i.test(text), 'no interpretation');
});

test('the facts lines use the signal\'s own direction', () => {
  const buy = factLinesModule.factLines({ ...facts, direction: 'buy', measured: { ...facts.measured, close_vs_ema50: 'above', ema50_direction: 'rising' } }, t).join(' ');
  assert.ok(buy.includes('highest high of the previous 20 candles'));
  assert.ok(buy.includes('above EMA 50'));
});

test('while the text is pending the facts and a caption show; when it passes the text replaces them and the caption goes', () => {
  const pending = factLinesModule.explanationView({ status: 'pending', facts }, t);
  assert.ok(pending.lines.length > 0 && pending.caption === 'The written explanation is still being prepared.' && !pending.text);
  const ready = factLinesModule.explanationView({ status: 'ready', text: 'A checked text.', facts }, t);
  assert.equal(ready.text, 'A checked text.');
  assert.equal(ready.lines.length, 0);
  assert.equal(ready.caption, undefined);
});

test('after 24 hours without a text the facts stay and the caption is gone', () => {
  const gaveUp = factLinesModule.explanationView({ status: 'gave_up', facts }, t);
  assert.ok(gaveUp.lines.length > 0);
  assert.equal(gaveUp.caption, undefined);
  assert.equal(gaveUp.text, undefined);
});

test('a signal with no facts shows nothing rather than an invented text', () => {
  assert.equal(factLinesModule.explanationView({ status: 'pending' }, t).lines.length, 0);
  assert.equal(factLinesModule.explanationView(undefined, t).lines.length, 0);
  assert.equal(factLinesModule.explanationView({ status: 'pending', facts: null }, t).caption, undefined, 'no caption without anything to show');
});

test('a closed signal without a text gets a plain result line from real numbers', () => {
  assert.equal(closeLine.plainResultLine('target', 2, 2, t), 'Closed at target 2. Result: 2R.');
  assert.equal(closeLine.plainResultLine('stopped', 0, -1, t), 'Stopped out. Result: −1R.');
  assert.match(closeLine.plainResultLine('expired', 0, 0, t), /^Expired .* Result: 0R\.$/);
});

// ---- the pipeline never holds a signal back and keeps the key on the server ----------------------------------------------------
test('the pipeline publishes without waiting for any text', () => {
  const index = fs.readFileSync(edge + 'index.ts', 'utf8');
  assert.ok(index.indexOf("generateExplanations(supabase") > index.indexOf("runRpc('publish_approved'"), 'explanations are tried after the signal is published');
  assert.ok(index.includes("runRpc('vet_pending'") && index.includes("runRpc('publish_approved'"), 'vetting and publishing always run');
  const migration = fs.readFileSync('supabase/migrations/20261128001800_signal_explanations.sql', 'utf8');
  assert.ok(migration.includes("vet_pending() still waits for generated text"), 'the wait for text is removed in the database');
});

test('the AI key never leaves the server', () => {
  for (const f of fs.readdirSync('src', { recursive: true }).filter((n) => /\.(ts|tsx)$/.test(n))) {
    const text = fs.readFileSync('src/' + f, 'utf8');
    assert.ok(!/generativelanguage|GEMINI|AI_API_KEY/.test(text), `${f} must not reference the AI service`);
  }
});

test('the app shows an explanation only from facts or a passed text, never the older plain rule text', () => {
  const detail = fs.readFileSync('src/data/signal-detail.ts', 'utf8');
  assert.ok(!/signal\.reason|item\.reason/.test(detail), 'the signal detail no longer reads the old reason text');
  assert.ok(detail.includes('explanationFor('));
});

test('a stop or expiry after a target says so, and an older text that does not is not shown', () => {
  assert.equal(closeLine.plainResultLine('stopped', 1, 1, t), 'Reached target 1, then came back to the stop. Counted as 1R; held to the stop it was −1R.');
  assert.equal(closeLine.plainResultLine('expired', 2, 2, t), 'Reached target 2, then the time ran out. Counted as 2R.');
  assert.equal(closeLine.plainResultLine('stopped', 0, -1, t), 'Stopped out. Result: −1R.', 'a stop before any target is a plain loss with a real minus sign');
  assert.equal(closeLine.visibleCloseText('It hit the stop, resulting in 1R.', 'ready', 'stopped', 1), undefined, 'a stop after a target with no word on how it was counted is hidden');
  assert.equal(closeLine.visibleCloseText('Stopped after target 1. The result counts at target 1: 1R.', 'ready', 'stopped', 1), 'Stopped after target 1. The result counts at target 1: 1R.');
  assert.equal(closeLine.visibleCloseText('The stop was hit, resulting in −1R.', 'ready', 'stopped', 0), 'The stop was hit, resulting in −1R.');
});

test('history lists targets in order when they happen at the same moment, and shows a corrected result', () => {
  const h = load('src/lib/signal-history.ts');
  const rows = [
    { id: 'c', signal_id: 's', kind: 'tp2_hit', occurred_at: '2026-12-03T13:00:00Z', change: null },
    { id: 'a', signal_id: 's', kind: 'published', occurred_at: '2026-12-03T05:05:00Z', change: null },
    { id: 'b', signal_id: 's', kind: 'tp1_hit', occurred_at: '2026-12-03T13:00:00Z', change: null },
    { id: 'd', signal_id: 's', kind: 'result_corrected', occurred_at: '2026-12-03T21:00:00Z', change: null },
  ];
  const lines = h.historyLines(rows, (k) => k);
  assert.equal(lines.map((l) => l.id).join(''), 'abcd');
  assert.equal(lines[3].label, 'history.kind.result_corrected');
});
