-- Every signal is published at once and carries a "why this signal" note built from facts the code measured. A written explanation
-- (from the AI) replaces the plain facts only after it passes every check. Nothing is ever held back, and no generic text is shown.

-- 1. State of the explanation, on the candidate (where the text is written) and mirrored onto the signal (what the app reads).
alter table signal_candidates drop constraint if exists signal_candidates_ai_status_check;
alter table signal_candidates add constraint signal_candidates_ai_status_check check (ai_status in ('pending', 'done', 'failed', 'skipped', 'gave_up'));
alter table signal_candidates
  add column if not exists ai_attempts int not null default 0,
  add column if not exists ai_failures jsonb not null default '[]'::jsonb,
  add column if not exists ai_next_at timestamptz,
  add column if not exists ai_until timestamptz,
  add column if not exists ai_edited_at timestamptz;

alter table signals
  add column if not exists facts jsonb,
  add column if not exists explanation_status text not null default 'none' check (explanation_status in ('none', 'pending', 'ready', 'gave_up')),
  add column if not exists explanation_text text,
  add column if not exists explanation_version int,
  add column if not exists explanation_attempts int not null default 0,
  add column if not exists explanation_failures jsonb not null default '[]'::jsonb,
  add column if not exists explanation_edited_by text,
  add column if not exists explanation_edited_at timestamptz;

-- Close text: same idea. none = not written yet, pending = being tried, ready = passed every check, gave_up = shows the plain result line.
alter table signals drop constraint if exists signals_close_text_status_check;
alter table signals
  add column if not exists close_text_attempts int not null default 0,
  add column if not exists close_text_failures jsonb not null default '[]'::jsonb,
  add column if not exists close_text_next_at timestamptz,
  add column if not exists close_text_until timestamptz,
  add column if not exists close_text_edited_by text,
  add column if not exists close_text_edited_at timestamptz;
update signals set close_text_status = case close_text_status when 'approved' then 'ready' when 'pending_review' then 'pending' when 'rejected' then 'none' else close_text_status end;
alter table signals add constraint signals_close_text_status_check check (close_text_status in ('none', 'pending', 'ready', 'gave_up'));

-- The approval step is gone: a text is shown when it passes the checks. Its helpers go with it.
drop trigger if exists signals_hold_close_text on signals;
drop function if exists hold_close_text();
drop function if exists approve_ai_text(text, uuid, text);
drop function if exists edit_ai_text(text, uuid, text, text);

-- 2. Facts. The code measures them from the same candles and with the same helpers the rules use; the AI only turns them into words.
create function build_candidate_facts(c signal_candidates) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  a record; h numeric[]; l numeric[]; cl numeric[]; opens timestamptz[]; n int; dp int; atr numeric; risk numeric;
  e20 numeric[]; e50 numeric[]; hh numeric; ll numeric; measured jsonb := '{}'::jsonb; trend text := null; slope text; vs text;
  mention jsonb; side text := c.direction::text; fmt_levels jsonb;
begin
  select symbol, name, asset_class, price_decimals into a from assets where id = c.asset_id;
  dp := a.price_decimals + 2;
  select array_agg(x.open_time order by x.open_time), array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time), array_agg(x.close order by x.open_time)
    into opens, h, l, cl
  from (select open_time, high, low, close from candles
        where asset_id = c.asset_id and timeframe = c.timeframe and is_final and open_time <= coalesce(c.candle_open_time, now())
        order by open_time desc limit 250) x;
  n := coalesce(array_length(cl, 1), 0);
  risk := abs(c.entry_price - c.stop_loss);
  if n >= 15 then atr := atr_last(h, l, cl, 14); end if;
  fmt_levels := jsonb_build_object(
    'entry', trim_scale(round(c.entry_price, dp))::text, 'stop', trim_scale(round(c.stop_loss, dp))::text,
    'tp1', trim_scale(round(c.tp1, dp))::text, 'tp2', trim_scale(round(c.tp2, dp))::text, 'tp3', trim_scale(round(c.tp3, dp))::text);

  if n >= 60 then
    e50 := ema_series(cl, 50);
    slope := case when e50[n] > e50[n - 10] then 'rising' when e50[n] < e50[n - 10] then 'falling' else 'flat' end;
    vs := case when cl[n] > e50[n] then 'above' when cl[n] < e50[n] then 'below' else 'at' end;
    trend := 'price closed ' || vs || ' a ' || slope || ' 50-candle moving average';
    measured := measured || jsonb_build_object('ema50', trim_scale(round(e50[n], dp))::text, 'ema50_10_candles_earlier', trim_scale(round(e50[n - 10], dp))::text,
                                               'ema50_direction', slope, 'close_vs_ema50', vs);
  end if;

  if c.rule = 'ema_cross' and n >= 70 then
    e20 := ema_series(cl, 20);
    measured := measured || jsonb_build_object(
      'ema20', trim_scale(round(e20[n], dp))::text, 'ema20_previous_candle', trim_scale(round(e20[n - 1], dp))::text,
      'ema50_previous_candle', trim_scale(round(e50[n - 1], dp))::text, 'close', trim_scale(round(cl[n], dp))::text,
      'cross', case when side = 'buy' then 'EMA 20 moved from at-or-below EMA 50 to above it' else 'EMA 20 moved from at-or-above EMA 50 to below it' end);
    mention := '["EMA 20", "EMA 50", "moving average", "average", "ATR", "trend"]'::jsonb;
  elsif c.rule = 'breakout' and n >= 25 then
    select max(v) into hh from unnest(h[n - 20:n - 1]) v;
    select min(v) into ll from unnest(l[n - 20:n - 1]) v;
    measured := measured || jsonb_build_object(
      'close', trim_scale(round(cl[n], dp))::text, 'close_previous_candle', trim_scale(round(cl[n - 1], dp))::text,
      'prior_20_candle_high', trim_scale(round(hh, dp))::text, 'prior_20_candle_low', trim_scale(round(ll, dp))::text,
      'candle_range', trim_scale(round(h[n] - l[n], dp))::text,
      'candle_range_in_atr', case when atr > 0 then trim_scale(round((h[n] - l[n]) / atr, 2))::text else null end,
      'broke', case when side = 'buy' then 'closed above the highest high of the previous 20 candles' else 'closed below the lowest low of the previous 20 candles' end);
    mention := '["20-candle high", "20-candle low", "highest high", "lowest low", "ATR", "range", "trend"]'::jsonb;
    if n >= 60 then mention := mention || '["EMA 50", "moving average", "average"]'::jsonb; end if;
  else
    mention := '["ATR"]'::jsonb;
  end if;

  return jsonb_build_object(
    'asset', a.symbol || ' (' || a.name || ')',
    'market', a.asset_class,
    'direction', side,
    'timeframe', timeframe_label(c.timeframe),
    'rule', c.rule,
    'levels', fmt_levels,
    'distance_entry_to_stop', trim_scale(round(risk, dp))::text,
    'reward_to_risk', jsonb_build_object(
      'tp1', trim_scale(round(abs(c.tp1 - c.entry_price) / nullif(risk, 0), 2))::text,
      'tp2', trim_scale(round(abs(c.tp2 - c.entry_price) / nullif(risk, 0), 2))::text,
      'tp3', trim_scale(round(abs(c.tp3 - c.entry_price) / nullif(risk, 0), 2))::text),
    'atr14', case when atr is not null then trim_scale(round(atr, dp))::text else null end,
    'stop_rule', 'stop is 1.5 times ATR(14) from entry; targets are 1, 2 and 3 times that distance',
    'measured', measured,
    'trend_read', trend,
    'candle_opened_at', to_char(coalesce(c.candle_open_time, now()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'mentionable', mention);
end $$;
revoke all on function build_candidate_facts(signal_candidates) from public, anon, authenticated;

-- Facts exist from the moment a candidate is made, so a signal never has to wait for anything to have its measured values.
create function set_candidate_facts() returns trigger language plpgsql set search_path = public as $$
begin
  if new.rule is not null and new.ai_facts is null then
    new.ai_facts := build_candidate_facts(new);
  end if;
  return new;
end $$;
create trigger signal_candidates_facts before insert on signal_candidates for each row execute function set_candidate_facts();
revoke all on function set_candidate_facts() from public, anon, authenticated;

-- 3. The signal mirrors the candidate's facts and explanation, so the app reads one row.
create function mirror_explanation_to_signal() returns trigger language plpgsql set search_path = public as $$
begin
  update signals s set
    facts = new.ai_facts,
    explanation_status = case when new.ai_status = 'done' then 'ready' when new.ai_status = 'gave_up' then 'gave_up' else 'pending' end,
    explanation_text = case when new.ai_status = 'done' then new.ai_text end,
    explanation_version = case when new.ai_status = 'done' then new.ai_version end,
    explanation_attempts = new.ai_attempts,
    explanation_failures = new.ai_failures,
    explanation_edited_by = new.ai_edited_by,
    explanation_edited_at = new.ai_edited_at
  where s.candidate_id = new.id;
  return new;
end $$;
create trigger signal_candidates_mirror after update of ai_facts, ai_text, ai_status, ai_version, ai_attempts, ai_failures, ai_edited_by, ai_edited_at
  on signal_candidates for each row execute function mirror_explanation_to_signal();
revoke all on function mirror_explanation_to_signal() from public, anon, authenticated;

create function init_signal_explanation() returns trigger language plpgsql set search_path = public as $$
declare c signal_candidates;
begin
  if new.candidate_id is null then return new; end if;
  select * into c from signal_candidates where id = new.candidate_id;
  if not found then return new; end if;
  update signals s set
    facts = c.ai_facts,
    explanation_status = case when c.ai_status = 'done' then 'ready' when c.ai_status = 'gave_up' then 'gave_up' else 'pending' end,
    explanation_text = case when c.ai_status = 'done' then c.ai_text end,
    explanation_version = case when c.ai_status = 'done' then c.ai_version end,
    explanation_attempts = c.ai_attempts,
    explanation_failures = c.ai_failures
  where s.id = new.id;
  -- Keep trying for 24 hours from publication.
  update signal_candidates set ai_until = coalesce(ai_until, new.published_at + interval '24 hours'),
         ai_next_at = coalesce(ai_next_at, now() + interval '5 minutes')
  where id = c.id and ai_status in ('pending', 'failed');
  return new;
end $$;
create trigger signals_init_explanation after insert on signals for each row execute function init_signal_explanation();
revoke all on function init_signal_explanation() from public, anon, authenticated;

-- 4. Never hold a candidate back for its text.
do $$
declare def text;
begin
  select pg_get_functiondef('public.vet_pending()'::regprocedure) into def;
  if def like '%interval ''10 minutes''%' then
    def := replace(def, ' and (ai_status <> ''pending'' or created_at < now() - interval ''10 minutes'')', '');
    execute def;
  end if;
  if pg_get_functiondef('public.vet_pending()'::regprocedure) like '%10 minutes%' then
    raise exception 'vet_pending() still waits for generated text; nothing was changed';
  end if;
  -- The published reason is the plain rule text; the app shows the facts or the written explanation, never this one.
  select pg_get_functiondef('public.publish_approved()'::regprocedure) into def;
  if def like '%ai_approved_at%' then
    def := replace(def, 'coalesce(nullif(case when c.ai_approved_at is not null then c.ai_text end, ''''), c.rationale)', 'c.rationale');
    def := replace(def, 'case when c.ai_approved_at is not null and nullif(c.ai_text, '''') is not null then c.ai_version end', 'null');
    execute def;
  end if;
end $$;

-- 5. Rule notes: what each rule is and how to describe it, written once, versioned and editable. The AI is given the note for the rule
--    that fired.
create table rule_explainers (
  rule text not null,
  version int not null,
  body jsonb not null,
  is_active boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  primary key (rule, version)
);
create unique index rule_explainers_one_active on rule_explainers (rule) where is_active;
alter table rule_explainers enable row level security;
revoke all on rule_explainers from anon, authenticated;

create function active_rule_explainer(p_rule text) returns jsonb
language sql stable security definer set search_path = public as $$
  select body from rule_explainers where rule = p_rule and is_active limit 1
$$;
revoke all on function active_rule_explainer(text) from public, anon, authenticated;
grant execute on function active_rule_explainer(text) to service_role;

insert into rule_explainers (rule, version, body, is_active, notes) values
('ema_cross', 1, jsonb_build_object(
  'what_it_is', 'A crossover of two moving averages, measured on closed candles. EMA 20 is the exponential moving average of the last 20 closing prices and EMA 50 uses the last 50. EMA 20 reacts faster than EMA 50.',
  'what_a_trader_looks_at', 'Whether the faster average has moved to the other side of the slower one, whether the slower average is already sloping the same way, and whether price closed on the same side of the slower average.',
  'plain_words', 'A short-term average of price has moved past a longer-term average, and the longer-term average is already leaning the same way. Traders often watch this as a sign that momentum may be shifting. It describes what has just happened. It is not a forecast.',
  'how_the_levels_work', 'Entry is the close of the candle that completed the crossover. The stop is placed 1.5 times ATR away from entry, on the other side of the trade. The three targets are 1, 2 and 3 times the distance from entry to stop.',
  'fails_if', 'Price closes back across the 50-candle average, or reaches the stop.',
  'may_mention', jsonb_build_array('EMA 20 and EMA 50 values', 'the direction of EMA 50', 'where the close is relative to EMA 50', 'ATR', 'the entry, stop and target levels', 'the timeframe'),
  'never_mention', jsonb_build_array('predictions of where price will go', 'volume', 'news', 'support or resistance', 'chart patterns', 'any indicator not in the facts')),
 true, 'Written from standard technical-analysis definitions. Describes, never predicts.'),
('breakout', 1, jsonb_build_object(
  'what_it_is', 'A breakout of a recent range, measured on closed candles. The rule compares the latest close with the highest high and lowest low of the previous 20 candles.',
  'what_a_trader_looks_at', 'Whether the latest candle closed beyond the previous 20-candle high (or low) for the first time, and whether that candle was of ordinary size rather than an extreme one, measured against ATR.',
  'plain_words', 'Price has closed beyond the highest high (or lowest low) of the last 20 candles. Traders watch these moments because a move out of a recent range can mean one side is taking control. It describes what has just happened. It is not a forecast.',
  'how_the_levels_work', 'Entry is the close of the breakout candle. The stop is placed 1.5 times ATR away from entry, on the other side of the trade. The three targets are 1, 2 and 3 times the distance from entry to stop.',
  'fails_if', 'Price falls back into the earlier range and reaches the stop.',
  'may_mention', jsonb_build_array('the close and the previous 20-candle high or low', 'the candle range compared with ATR', 'ATR', 'the entry, stop and target levels', 'the timeframe', 'EMA 50 only if it is in the facts'),
  'never_mention', jsonb_build_array('predictions of where price will go', 'volume', 'news', 'support or resistance', 'chart patterns', 'any indicator not in the facts')),
 true, 'Written from standard technical-analysis definitions. Describes, never predicts.');

-- 6. The prompt, version 2. Version 1 stays for the record and is switched off.
update ai_prompts set is_active = false where key = 'signal_text' and is_active;
insert into ai_prompts (key, version, text, is_active, notes) values ('signal_text', 2,
'You write the short "why this signal" note that is shown with one trading signal. The reader has never read a chart, so write for them.

You are given facts that were measured by code, and a note about the rule that fired. Use only those.

How to write it:
- 2 to 4 short sentences, about 60 to 90 words in total. Plain words, calm tone.
- Say what the rule noticed, using the measured values from the facts. Say what that kind of move is often read as, with careful words such as "often", "can", "traders watch". Never say what will happen.
- Explain each trading term in a few words the first time you use it. For example: a moving average is the average closing price over a set number of candles; ATR is the typical size of a recent candle.
- Mention the entry and the stop, and say in a few words that the stop is where the idea is treated as wrong. Say what would make the idea fail, using the rule note.
- Use only numbers that appear in the facts, written the same way. Name only indicators and levels that appear in the facts. Do not mention volume, news, support, resistance or chart patterns.
- The direction and the timeframe must be the ones in the facts.
- No predictions, no promises, no advice, no hype. Never write "you should", "will reach", "guaranteed", "would have", "could have" or "might have". No exclamation marks, no emojis, no lists, no markdown.
- If previous_failures is given, an earlier attempt was rejected for those reasons. Do not repeat them.

Reply with the text only.',
 true, 'Version 2: uses measured facts and the rule note. Does not use the reader''s experience level.');

-- 7. The close text has its own prompt.
insert into ai_prompts (key, version, text, is_active, notes) values ('close_text', 1,
'You write the short "how it closed" note for one finished trading signal. The reader has never read a chart.

You are given facts: what happened, in order, with prices and times, and the result. Use only those.

How to write it:
- 2 or 3 short sentences. Say what happened in the order it happened, then the result.
- Write the result exactly as it appears in the facts (for example 3R or a negative one with a real minus sign), with no space before the R.
- Use the times exactly as given in the facts ("about half a day"). Do not work out or invent any time.
- Use only prices and levels from the facts. Do not mention anything the price did after the signal closed.
- Do not use the word "position". Do not use hypothetical wording such as "would have", "could have" or "might have". No advice, no moral, no closing sentence that explains trading in general.
- Vary how you begin. avoid_openings lists openings used recently; do not begin with any of them.
- Plain text only: no exclamation marks, no emojis, no lists.

Reply with the text only.', true, 'Version 1.');

-- 8. Helpers for the pipeline. Only the service role can call them.
create function refresh_candidate_facts(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update signal_candidates sc set ai_facts = build_candidate_facts(sc) where sc.id = p_id and sc.rule is not null;
end $$;
revoke all on function refresh_candidate_facts(uuid) from public, anon, authenticated;
grant execute on function refresh_candidate_facts(uuid) to service_role;

-- Stops trying for a text when its time is up or its signal has closed. The signal keeps showing its facts.
create function close_out_explanations() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; m int;
begin
  update signal_candidates c set ai_status = 'gave_up'
  where c.ai_status in ('pending', 'failed')
    and exists (select 1 from signals s where s.candidate_id = c.id
                and (s.status not in ('active', 'tp1_hit', 'tp2_hit') or (c.ai_until is not null and c.ai_until <= now())));
  get diagnostics m = row_count; n := n + m;
  update signals set close_text_until = closed_at + interval '24 hours'
  where closed_at is not null and close_text_until is null and close_text_status in ('none', 'pending');
  update signals set close_text_status = 'gave_up'
  where close_text_status in ('none', 'pending') and close_text_until is not null and close_text_until <= now();
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;
revoke all on function close_out_explanations() from public, anon, authenticated;
grant execute on function close_out_explanations() to service_role;

-- Editing a text by hand: it is shown at once and records who and when.
create function edit_explanation(p_kind text, p_id uuid, p_who text, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_who), '') = '' or coalesce(trim(p_text), '') = '' then raise exception 'say who is editing and give the new text'; end if;
  if p_kind = 'reason' then
    update signal_candidates set ai_text = p_text, ai_status = 'done', ai_edited_by = p_who, ai_edited_at = now(), ai_next_at = null where id = p_id;
    if not found then raise exception 'no such candidate'; end if;
  elsif p_kind = 'close' then
    update signals set close_text = p_text, close_text_status = 'ready', close_text_edited_by = p_who, close_text_edited_at = now(), close_text_next_at = null where id = p_id;
    if not found then raise exception 'no such signal'; end if;
  else
    raise exception 'kind must be reason or close';
  end if;
end $$;
revoke all on function edit_explanation(text, uuid, text, text) from public, anon, authenticated;

-- Try again from the start (for the next pipeline run).
create function regenerate_explanation(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'reason' then
    update signal_candidates set ai_status = 'pending', ai_attempts = 0, ai_failures = '[]'::jsonb, ai_next_at = now(), ai_until = now() + interval '24 hours', ai_text = null where id = p_id;
    if not found then raise exception 'no such candidate'; end if;
  elsif p_kind = 'close' then
    update signals set close_text = null, close_text_status = 'none', close_text_attempts = 0, close_text_failures = '[]'::jsonb, close_text_next_at = null, close_text_until = now() + interval '24 hours' where id = p_id;
    if not found then raise exception 'no such signal'; end if;
  else
    raise exception 'kind must be reason or close';
  end if;
end $$;
revoke all on function regenerate_explanation(text, uuid) from public, anon, authenticated;

-- 9. Existing signals. Facts are measured for every signal that came from a candidate. Open signals get a fresh 24 hours for a written
--    text (the earlier held texts are discarded and written again under the new rules); closed ones keep their facts.
update signal_candidates c set ai_facts = build_candidate_facts(c)
where c.rule is not null and exists (select 1 from signals s where s.candidate_id = c.id);

update signal_candidates c set ai_status = 'pending', ai_attempts = 0, ai_failures = '[]'::jsonb, ai_text = null, ai_version = null,
       ai_next_at = now(), ai_until = now() + interval '24 hours'
where exists (select 1 from signals s where s.candidate_id = c.id and s.status in ('active', 'tp1_hit', 'tp2_hit'));

update signal_candidates c set ai_status = 'gave_up'
where c.ai_status <> 'gave_up' and c.ai_status <> 'done' and exists (select 1 from signals s where s.candidate_id = c.id and s.status not in ('active', 'tp1_hit', 'tp2_hit'));

-- Close texts: everything written before is discarded. Signals closed in the last 48 hours get written again; older ones show the plain line.
update signals set close_text = null, close_text_draft = null, close_text_note = null,
       close_text_status = 'none', close_text_attempts = 0, close_text_failures = '[]'::jsonb, close_text_next_at = null,
       close_text_until = case when closed_at > now() - interval '48 hours' then now() + interval '24 hours' else closed_at + interval '24 hours' end
where closed_at is not null and not is_sample;
update signals set close_text_status = 'gave_up' where close_text_status = 'none' and close_text_until is not null and close_text_until <= now();

-- 10. Wording for the measured facts and the plain result line.

insert into app_copy (key, locale, text, version, max_len) values
  ('facts.rule.ema_cross.buy', 'en', 'Rule: EMA 20 crossed above EMA 50 on the {timeframe} chart.', 1, 100),
  ('facts.rule.ema_cross.sell', 'en', 'Rule: EMA 20 crossed below EMA 50 on the {timeframe} chart.', 1, 100),
  ('facts.rule.breakout.buy', 'en', 'Rule: the {timeframe} candle closed above the highest high of the previous 20 candles.', 1, 110),
  ('facts.rule.breakout.sell', 'en', 'Rule: the {timeframe} candle closed below the lowest low of the previous 20 candles.', 1, 110),
  ('facts.measured.ema', 'en', 'On the last closed candle, EMA 20 was {ema20} and EMA 50 was {ema50}.', 1, 110),
  ('facts.measured.breakout.buy', 'en', 'The close was {close}. The highest high of the previous 20 candles was {level}.', 1, 110),
  ('facts.measured.breakout.sell', 'en', 'The close was {close}. The lowest low of the previous 20 candles was {level}.', 1, 110),
  ('facts.trend', 'en', 'The close was {vs} EMA 50, and EMA 50 was {slope}.', 1, 90),
  ('facts.levels.entryStop', 'en', 'Entry {entry}. Stop {stop}.', 1, 70),
  ('facts.levels.targets', 'en', 'Targets {tp1}, {tp2} and {tp3}.', 1, 70),
  ('facts.distance', 'en', 'The stop is {distance} from the entry. Targets are 1, 2 and 3 times that distance.', 1, 110),
  ('facts.atr', 'en', 'ATR(14), the typical candle size, was {atr}.', 1, 80),
  ('facts.caption.pending', 'en', 'The written explanation is still being prepared.', 1, 80),
  ('closed.line.target', 'en', 'Closed at target {n}. Result: {result}.', 1, 70),
  ('closed.line.stopped', 'en', 'Stopped out. Result: {result}.', 1, 70),
  ('closed.line.expired', 'en', 'Expired before reaching its stop or a target. Result: {result}.', 1, 90)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
