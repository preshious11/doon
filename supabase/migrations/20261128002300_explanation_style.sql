-- Explanation and close text style. New versions of the rule notes and the two prompts; the old versions stay in the tables, switched off.
-- Nothing here touches signals, outcomes or Stats. The text rules are in the prompts and in the checks of the run-pipeline function.

-- 1. Rule notes, version 2: describe what the chart did, say what the setup means for how the idea works, then where it fails.
--    No stock phrase, no forward-looking claim.
update rule_explainers set is_active = false where rule in ('ema_cross', 'breakout') and is_active;

insert into rule_explainers (rule, version, body, is_active, notes) values
('ema_cross', 2, jsonb_build_object(
  'what_it_is', 'A crossover of two moving averages, measured on closed candles. EMA 20 is the exponential moving average of the last 20 closing prices and EMA 50 uses the last 50. EMA 20 reacts faster than EMA 50.',
  'what_the_chart_did', 'The faster average has moved to the other side of the slower one, and the slower average already slopes the same way. In plain words, for a sell: the short average has dropped under the longer one. For a buy: the short average has climbed over the longer one.',
  'what_it_means_for_the_idea', 'The idea follows the side the averages now point to. A buy goes with a short average that has moved over the long one, a sell with one that has moved under it. The trade is built on that one chart fact and nothing else.',
  'how_the_levels_work', 'Entry is the close of the candle that completed the crossover. The stop is placed 1.5 times ATR away from entry, on the other side of the trade. The three targets are 1, 2 and 3 times the distance from entry to stop.',
  'fails_if', 'Price closes back across the 50-candle average, or reaches the stop.',
  'how_to_write_it', 'Describe what the chart did. Do not say what it may lead to, what traders think of it, or what it signals. Use one concrete detail from this signal: the asset, the size of the stop in percent, or the risk to reward.',
  'may_mention', jsonb_build_array('EMA 20 and EMA 50 values', 'the direction of EMA 50', 'where the close is relative to EMA 50', 'ATR', 'the entry, stop and target levels', 'the timeframe'),
  'never_mention', jsonb_build_array('predictions of where price will go', 'momentum', 'what traders usually think', 'volume', 'news', 'support or resistance', 'chart patterns', 'any indicator not in the facts')),
 true, 'Version 2: no stock phrase and no forward-looking claim.'),
('breakout', 2, jsonb_build_object(
  'what_it_is', 'A breakout of a recent range, measured on closed candles. The rule compares the latest close with the highest high and lowest low of the previous 20 candles.',
  'what_the_chart_did', 'The latest candle closed beyond the highest high (or lowest low) of the previous 20 candles for the first time, and that candle was of ordinary size rather than an extreme one, measured against ATR.',
  'what_it_means_for_the_idea', 'The idea follows the side price just moved to. A close above the 20-candle high is a buy, a close below the 20-candle low is a sell. The trade is built on that one chart fact and nothing else.',
  'how_the_levels_work', 'Entry is the close of the breakout candle. The stop is placed 1.5 times ATR away from entry, on the other side of the trade. The three targets are 1, 2 and 3 times the distance from entry to stop.',
  'fails_if', 'Price falls back into the earlier range and reaches the stop.',
  'how_to_write_it', 'Describe what the chart did. Do not say what it may lead to, what traders think of it, or what it signals. Use one concrete detail from this signal: the asset, the size of the stop in percent, or the risk to reward.',
  'may_mention', jsonb_build_array('the close and the previous 20-candle high or low', 'the candle range compared with ATR', 'ATR', 'the entry, stop and target levels', 'the timeframe', 'EMA 50 only if it is in the facts'),
  'never_mention', jsonb_build_array('predictions of where price will go', 'momentum', 'what traders usually think', 'one side taking control', 'volume', 'news', 'support or resistance', 'chart patterns', 'any indicator not in the facts')),
 true, 'Version 2: no stock phrase and no forward-looking claim.');

-- 2. The explanation prompt, version 3.
update ai_prompts set is_active = false where key = 'signal_text' and is_active;
insert into ai_prompts (key, version, text, is_active, notes) values ('signal_text', 3,
'You write the short "why this signal" note that is shown with one trading signal. The reader has never read a chart, so write for them.

You are given facts that were measured by code, a note about the rule that fired, an opening_style and avoid_openings. Use only those.

How to write it:
- 2 to 4 short sentences, about 60 to 90 words in total. Plain words, calm tone.
- First say what the chart did, in plain words, using the measured values. For example "the short average has dropped under the longer one" or "the price closed below the lowest point of the last 20 candles". Describe it. Never say what it may lead to.
- Then say what that setup means for how this idea works: which way the trade goes, and that it rests on that one chart fact.
- Then say where it fails: the stop, and the failure condition in the rule note.
- Use at least one detail that belongs to this signal: the asset name, the size of the stop as a percent of the entry (derived.stop_distance_percent, written with a % sign), or the risk to reward (reward_to_risk, written for example as 2R for the second target).
- Follow opening_style for the first sentence. Never begin with an indicator name such as EMA, ATR or "moving average". Do not begin like any text in avoid_openings. Change the order of the sentences from one text to the next.
- Explain each trading term in a few words the first time you use it. A moving average is the average closing price over a set number of candles; ATR is the typical size of a recent candle.
- Use only numbers that appear in the facts, written the same way. Name only indicators and levels that appear in the facts. Do not mention volume, news, support, resistance or chart patterns.
- The direction and the timeframe must be the ones in the facts.
- No forward-looking or interpretive words. Never write "momentum", "potential", "may", "might", "could", "can indicate", "signals", "a sign of", "traders watch", "traders often", "likely", "bullish", "bearish" or "reversal". No predictions, promises, advice or hype. Never write "you should", "will reach", "guaranteed", "would have", "could have" or "might have". No exclamation marks, no emojis, no lists, no markdown.
- If previous_failures is given, an earlier attempt was rejected for those reasons. Do not repeat them.

Reply with the text only.',
 true, 'Version 3: describes what the chart did, no prediction, varied openings, one detail from the signal.');

-- 3. The close text prompt, version 2.
update ai_prompts set is_active = false where key = 'close_text' and is_active;
insert into ai_prompts (key, version, text, is_active, notes) values ('close_text', 2,
'You write the short "how it closed" note for one finished trading signal. The reader has never read a chart.

You are given facts: what happened, in order, with prices and ready-made timing, and the result. Use only those.

How to write it:
- 2 or 3 short sentences. Say what happened in the order it happened, then the result.
- Each step in what_happened_in_order has a "when" that already says how long after the step before it. Use it as written. Never work out or invent a time.
- how_the_result_was_counted says how the result was counted. Say it in your own words without changing its meaning, in particular which target the result counts at. When a target was reached and the signal then went to the stop or expired, say so plainly. Never imply a clean win or a clean loss when the sequence was mixed.
- Write the result exactly as it appears in the facts (for example 3R or a negative one with a real minus sign), with no space before the R.
- If price_when_time_ran_out is given, write it as "the price was X when the time ran out". Never write "expired at X": that price is where the market was, it is not a target.
- Use only prices and levels from the facts. Do not mention anything the price did after the signal closed.
- Do not use the word "position". Do not use hypothetical wording such as "would have", "could have" or "might have". No advice, no moral, no closing sentence that explains trading in general.
- Vary how you begin. avoid_openings lists openings used recently; do not begin with any of them. Begin with the asset name only when none of avoid_openings does; otherwise begin with what happened.
- Plain text only: no exclamation marks, no emojis, no lists.

Reply with the text only.', true, 'Version 2: says how the result was counted, relative timing, asset name rarely first.');
