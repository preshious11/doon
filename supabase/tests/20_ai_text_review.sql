-- Facts, explanations and close texts. A signal is always published at once; a written text replaces the facts only when it is ready.

-- test: facts are measured by code from the candles the rule used, and stored with the candidate
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; f jsonb; expected_high numeric;
begin
  select id into a from assets where symbol = 'SOL/USDT';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', (select jsonb_agg(jsonb_build_object('t', to_char((t - (i || ' hours')::interval) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100 + i * 0.1, 'h', 100.5 + i * 0.1, 'l', 99.5 + i * 0.1, 'c', 100 + i * 0.1, 'v', 1)) from generate_series(0, 79) i));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale)
  values (a, 'sell', 100, 103, 97, 94, 91, '1h', 'breakout', t, 2, 'f1', 'plain') returning id into c;
  select ai_facts into f from signal_candidates where id = c;
  assert f is not null, 'facts are stored when the candidate is made';
  assert f ->> 'direction' = 'sell' and f ->> 'timeframe' = '1-hour' and f ->> 'rule' = 'breakout', 'direction, timeframe and rule';
  assert f #>> '{levels,entry}' = '100' and f #>> '{levels,stop}' = '103' and f #>> '{levels,tp3}' = '91', 'the levels are the signal''s own';
  assert f #>> '{reward_to_risk,tp1}' = '1' and f #>> '{reward_to_risk,tp2}' = '2' and f #>> '{reward_to_risk,tp3}' = '3', 'risk to reward is measured from the levels';
  assert f ->> 'distance_entry_to_stop' = '3', 'the distance from entry to stop';
  select max(high) into expected_high from (select high from candles where asset_id = a and timeframe = '1h' and is_final order by open_time desc offset 1 limit 20) x;
  assert (f #>> '{measured,prior_20_candle_high}')::numeric = expected_high, 'the 20-candle high is the one the rule uses';
  assert (f #>> '{measured,close}')::numeric = 100, 'the close is the last candle''s close';
  assert f -> 'mentionable' ? '20-candle high', 'the writer may only mention what is listed';
  assert not (f -> 'mentionable' ? 'RSI'), 'indicators that were not measured are not listed';
  assert f ->> 'trend_read' like 'price closed % a % 50-candle moving average', 'the trend read is built by code: ' || coalesce(f ->> 'trend_read', 'null');
end $$;

-- test: a signal is published at once, with its facts, even when no text exists; the text appears on the signal when it passes
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; sid uuid;
begin
  select id into a from assets where symbol = 'SOL/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale, ai_status)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'p1', 'plain rule text', 'pending') returning id into c;
  perform vet_pending();
  perform publish_approved();
  select id into sid from signals where candidate_id = c;
  assert sid is not null, 'the signal is published although no text exists';
  assert (select explanation_status from signals where id = sid) = 'pending', 'the signal shows its facts while the text is pending';
  assert (select facts is not null and facts ->> 'rule' = 'ema_cross' from signals where id = sid), 'the facts are on the signal';
  assert (select explanation_text is null from signals where id = sid), 'no text is invented';
  assert (select ai_until > now() + interval '23 hours' and ai_next_at <= now() + interval '6 minutes' from signal_candidates where id = c), 'retries are scheduled for 24 hours, the first in 5 minutes';

  update signal_candidates set ai_status = 'done', ai_text = 'A checked explanation.', ai_version = 2, ai_attempts = 2 where id = c;
  assert (select explanation_status = 'ready' and explanation_text = 'A checked explanation.' and explanation_version = 2 and explanation_attempts = 2 from signals where id = sid), 'a passing text replaces the facts at once';

  perform edit_explanation('reason', c, 'tester', 'An edited explanation.');
  assert (select explanation_text = 'An edited explanation.' and explanation_edited_by = 'tester' and explanation_edited_at is not null from signals where id = sid), 'an edit shows at once and records who and when';

  perform regenerate_explanation('reason', c);
  assert (select explanation_status = 'pending' and explanation_text is null and explanation_attempts = 0 from signals where id = sid), 'regenerate starts again and shows the facts';
end $$;

-- test: a signal whose text is ready before it is published carries it from the start
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; sid uuid;
begin
  select id into a from assets where symbol = 'ADA/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale, ai_status, ai_text, ai_version, ai_attempts)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'breakout', t, 2, 'r1', 'plain', 'done', 'Ready before publishing.', 2, 1) returning id into c;
  perform vet_pending();
  perform publish_approved();
  select id into sid from signals where candidate_id = c;
  assert (select explanation_status = 'ready' and explanation_text = 'Ready before publishing.' from signals where id = sid), 'a text that passed before publishing is published with the signal';
end $$;

-- test: tries stop when the signal closes or 24 hours pass, and the signal keeps showing its facts
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; sid uuid;
begin
  select id into a from assets where symbol = 'XRP/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale, ai_status)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'g1', 'plain', 'pending') returning id into c;
  perform vet_pending();
  perform publish_approved();
  select id into sid from signals where candidate_id = c;
  assert close_out_explanations() >= 0 and (select ai_status from signal_candidates where id = c) = 'pending', 'an open signal inside its 24 hours keeps trying';
  update signal_candidates set ai_until = now() - interval '1 minute' where id = c;
  perform close_out_explanations();
  assert (select ai_status = 'gave_up' from signal_candidates where id = c), 'after 24 hours it gives up';
  assert (select explanation_status = 'gave_up' and facts is not null and explanation_text is null from signals where id = sid), 'the signal keeps its facts and has no text';
end $$;

-- test: close text: pending until it passes, edits show at once, nothing is held for approval
do $$
declare sid uuid;
begin
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, closed_at, published_at)
  values ((select id from assets where symbol = 'DOGE/USDT'), 'buy', '1h', 100, 97, 103, 'stopped', false, now(), now() - interval '5 hours') returning id into sid;
  assert (select close_text_status = 'none' from signals where id = sid), 'a closed signal starts with no text';
  perform close_out_explanations();
  assert (select close_text_until between now() + interval '23 hours' and now() + interval '25 hours' from signals where id = sid), 'the window is 24 hours from the close';
  update signals set close_text = 'It reached the entry and then the stop.', close_text_status = 'ready' where id = sid;
  assert (select close_text_status = 'ready' from signals where id = sid), 'a text that passed is shown without approval';
  perform edit_explanation('close', sid, 'tester', 'An edited close text.');
  assert (select close_text = 'An edited close text.' and close_text_edited_by = 'tester' and close_text_edited_at is not null from signals where id = sid), 'an edit shows at once';
  perform regenerate_explanation('close', sid);
  assert (select close_text is null and close_text_status = 'none' and close_text_attempts = 0 from signals where id = sid), 'regenerate clears it';
  update signals set close_text_until = now() - interval '1 minute' where id = sid;
  perform close_out_explanations();
  assert (select close_text_status = 'gave_up' from signals where id = sid), 'after 24 hours the plain result line is used';
end $$;

-- test: only the database can edit or regenerate texts
do $$
begin
  assert not has_function_privilege('anon', 'edit_explanation(text, uuid, text, text)', 'EXECUTE'), 'anon must not edit';
  assert not has_function_privilege('authenticated', 'edit_explanation(text, uuid, text, text)', 'EXECUTE'), 'signed-in users must not edit';
  assert not has_function_privilege('authenticated', 'regenerate_explanation(text, uuid)', 'EXECUTE'), 'signed-in users must not regenerate';
  assert not has_function_privilege('authenticated', 'build_candidate_facts(signal_candidates)', 'EXECUTE'), 'signed-in users must not call the facts builder';
  assert has_function_privilege('service_role', 'close_out_explanations()', 'EXECUTE'), 'the pipeline can close out';
  assert (select count(*) from rule_explainers where is_active) = 2, 'both production rules have an active explainer';
  assert (select count(*) from ai_prompts where is_active and key = 'signal_text' and version = 3) = 1, 'prompt version 3 is the active one';
  assert (select count(*) from ai_prompts where is_active and key = 'close_text' and version = 3) = 1, 'the close text has its own prompt, version 3';
end $$;
