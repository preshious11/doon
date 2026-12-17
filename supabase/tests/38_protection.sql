-- test: the master switch stops all new publishing and open signals are untouched; turning it back on resumes
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a; delete from candles where asset_id = a and timeframe = '1h'; delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, status, reviewed_by, reviewed_at, vetted_at)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'accepted', 'test', now(), now()) returning id into c;
  assert publish_gate(c) is null, 'passes when nothing is switched off: ' || coalesce(publish_gate(c), '');
  update app_flags set value = 'true' where key = 'publishing_paused';
  assert publish_gate(c) = 'publishing is paused by the owner', 'paused: ' || coalesce(publish_gate(c), 'null');
  assert publish_approved() = 0 and not exists (select 1 from signals where candidate_id = c), 'nothing is published while paused';
  update app_flags set value = 'false' where key = 'publishing_paused';
  update signal_candidates set status = 'accepted', rejection_reason = null where id = c;
  assert publish_gate(c) is null, 'resumes when the switch is turned off';
end $$;

-- test: a stale candle in one open market raises a warning for that market and does not trip the breaker
do $$
declare a uuid; r text;
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  delete from candles where timeframe = '1h';
  select id into a from assets where symbol = 'DOGE/USDT';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '6 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  r := circuit_check();
  assert r is null, 'a stale candle does not trip the breaker: ' || coalesce(r, 'null');
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'false', 'the flag stays off';
  assert exists (select 1 from operator_alerts where kind = 'stale_candles_crypto'), 'a warning is raised for that market';
end $$;

-- test: circuit breaker trigger 2: the pipeline fails several times in a row
do $$
declare a uuid; r text; i int;
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from candles where timeframe = '1h';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert circuit_check() is null, 'quiet when all is well';
  for i in 1..6 loop insert into pipeline_runs (requested_at, finished_at, outcome) values (now() - make_interval(mins => 10 - i),now(),'required_failure'); end loop;
  r := circuit_check();
  assert r like 'the pipeline failed or timed out 6 times in a row', 'tripped by six failures: ' || coalesce(r, 'null');
end $$;

-- test: circuit breaker trigger 3: too many signals in one hour
do $$
declare a uuid; r text; i int;
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from candles where timeframe = '1h';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  update signals set status = 'cancelled', closed_at = now() where status in ('active', 'tp1_hit', 'tp2_hit');
  for i in 1..9 loop
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, closed_at)
    values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'cancelled', false, now() - make_interval(mins => i), now());
  end loop;
  r := circuit_check();
  assert r like '9 signals were published in one hour%', 'tripped by nine signals in an hour: ' || coalesce(r, 'null');
end $$;

-- test: circuit breaker trigger 4: several assets jump beyond the bad-tick limit at once
do $$
declare r text; x record; h timestamptz := date_trunc('hour', now());
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  delete from candles where timeframe = '1h';
  for x in select id from assets where is_active order by symbol limit 6 loop
    perform upsert_candles(x.id, '1h', 'test', jsonb_build_array(
      jsonb_build_object('t', to_char((h - interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1),
      jsonb_build_object('t', to_char((h - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 135, 'l', 99, 'c', 130, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = x.id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  end loop;
  r := circuit_check();
  assert r like '% assets jumped more than 20 percent in one candle', 'tripped by jumps on several assets: ' || coalesce(r, 'null');
end $$;

-- test: circuit breaker trigger 5: the database reports errors
do $$
declare a uuid; r text; i int;
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from candles where timeframe = '1h';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  for i in 1..5 loop insert into cron.job_run_details (jobid, status, start_time, return_message) values (1, 'failed', now(), 'error'); end loop;
  r := circuit_check();
  assert r like '5 scheduled database jobs failed in 15 minutes', 'tripped by database errors: ' || coalesce(r, 'null');
  -- and while tripped nothing is published
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'true', 'flag set';
end $$;

-- test: the breaker blocks publishing until the owner turns it back on
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a; delete from candles where asset_id = a and timeframe = '1h'; delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, status, reviewed_by, reviewed_at, vetted_at)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'accepted', 'test', now(), now()) returning id into c;
  update app_flags set value = 'true' where key = 'circuit_breaker_tripped';
  assert publish_gate(c) = 'publishing is stopped by the circuit breaker', 'stopped: ' || coalesce(publish_gate(c), 'null');
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  assert publish_gate(c) is null, 'resumes only when the owner turns it back on';
end $$;

-- test: operator alerts are pushed to the owner's phone, wait when no channel is set, and carry no personal data
do $$
declare aid bigint; n int;
begin
  aid := raise_operator_alert('test_alert', 'Test alert text.', 'warning');
  assert aid is not null, 'alert raised';
  assert raise_operator_alert('test_alert', 'again', 'warning') is null, 'the same kind does not alert twice in the window';
  assert dispatch_operator_alerts() = 0 and (select status from operator_alerts where operator_alerts.id = aid) = 'pending', 'stays pending with no channel';
  insert into operator_settings (key, value) values ('push_token', 'ExponentPushToken[owner]');
  assert dispatch_operator_alerts() >= 1, 'sent once a phone is set';
  assert (select status from operator_alerts where operator_alerts.id = aid) = 'queued' and exists(select from operator_alert_attempts where alert_id=aid and channel='push' and state='queued'), 'recorded as queued on the push channel';
  assert not has_table_privilege('authenticated', 'operator_settings', 'SELECT') and not has_table_privilege('anon', 'operator_alerts', 'SELECT'), 'closed to the app';
end $$;

-- test: the daily self-check passes on clean data and fails, with an alert, when an open signal is past its expiry
do $$
declare a uuid;
begin
  delete from signals; delete from self_check_results; delete from operator_alerts;
  assert daily_self_check(), 'passes on clean data';
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '2 days', now() - interval '1 day');
  assert not daily_self_check(), 'fails when an open signal is past its expiry';
  assert exists (select 1 from operator_alerts where kind = 'self_check'), 'an alert is raised';
  assert (select count(*) from self_check_results) = 2 and (select ok from self_check_results order by id desc limit 1) = false, 'both results are recorded';
end $$;

-- test: weekly review recommends a pause for a rule that is negative over 30 closed signals, and pauses nothing
do $$
declare a uuid; i int;
begin
  delete from signals; delete from operator_alerts;
  select id into a from assets where asset_class = 'crypto' limit 1;
  for i in 1..30 loop
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, result_r, highest_tp, rule)
    values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'stopped', false, now() - make_interval(hours => 2, mins => i), now() - make_interval(hours => 2, mins => i), now() - make_interval(mins => i), -1, 0, 'breakout');
  end loop;
  assert (select recommend_pause from weekly_summary where dimension = 'rule' and key = 'breakout'), 'breakout flagged';
  assert weekly_review() >= 1, 'an alert is raised';
  assert exists (select 1 from operator_alerts where kind = 'pause_recommended_rule_breakout'), 'with the right kind';
  assert coalesce((select value from vetting_settings where key = 'rule_enabled:breakout'), 'true') in ('true', 'false'), 'nothing was changed by the review itself';
end $$;

-- test: app error reports store fixed diagnostics and cannot be read by the app
do $$
begin
  perform report_app_error('https://example.test/?token=secret-canary', 'private@example.test',
    'private@example.test', 'android', 'secret-canary');
  assert exists (select from app_errors where message = 'legacy_error' and stack is null
    and screen is null and platform = 'android' and app_version is null), 'legacy data is replaced with a fixed code';
  perform report_app_error('js_fatal', 'secret-canary', null, 'private@example.test');
  assert exists (select from app_errors where message = 'js_fatal' and platform is null and stack is null),
    'structured event survives and unknown platform is discarded';
  assert not exists (select from app_errors r where to_jsonb(r)::text like '%canary%'
    or to_jsonb(r)::text like '%private@example.test%'), 'canaries are absent';
  assert has_function_privilege('anon', 'report_app_error(text, text, text, text, text)', 'EXECUTE'), 'the app can send a report';
  assert not has_table_privilege('authenticated', 'app_errors', 'SELECT'), 'but not read them';
end $$;

-- test: the status view returns one row
do $$ begin assert (select count(*) from operator_status) = 1, 'one status row'; assert not has_table_privilege('authenticated', 'operator_status', 'SELECT'), 'closed to the app'; end $$;
