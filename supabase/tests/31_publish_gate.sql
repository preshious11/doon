
-- test: a good accepted candidate passes the gate and is published once
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid := doon_fixture_helpers.gate_fixture(); n int;
begin
  assert publish_gate(c) is null, 'a good candidate passes: ' || coalesce(publish_gate(c), '');
  assert publish_approved() = 1, 'it is published';
  assert (select count(*) from signals where candidate_id = c) = 1, 'one signal';
  assert publish_approved() = 0, 'a second run publishes nothing';
end $$;

-- test: an accepted row that fails a check is NOT published (bad reward to risk, tiny stop, wrong order, missing level, never vetted)
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid; before_n int; why text;
begin
  select count(*) into before_n from signals;
  -- reward to risk 0.5 with a 0.1 ATR stop
  c := doon_fixture_helpers.gate_fixture('buy', 100, 99.9, 100.05, 100.1, 100.15, 2);
  assert publish_gate(c) is not null, 'bad levels are refused';
  assert publish_approved() = 0, 'nothing published';
  assert (select status from signal_candidates where id = c) = 'rejected' and (select rejection_reason from signal_candidates where id = c) like 'not published:%', 'the row is rejected with a reason';
  -- targets on the wrong side
  c := doon_fixture_helpers.gate_fixture('buy', 100, 97, 97, 94, 91);
  assert publish_gate(c) like 'stop and targets are not in the right order%', 'wrong order: ' || coalesce(publish_gate(c), 'pass');
  -- sell with a stop below the entry
  c := doon_fixture_helpers.gate_fixture('sell', 100, 97, 103, 106, 109);
  assert publish_gate(c) like 'stop and targets are not in the right order%', 'sell with the stop below entry';
  -- a missing target
  c := doon_fixture_helpers.gate_fixture();
  update signal_candidates set tp3 = null where id = c;
  assert publish_gate(c) like 'levels are missing%', 'null target';
  -- never vetted
  c := doon_fixture_helpers.gate_fixture();
  update signal_candidates set vetted_at = null where id = c;
  assert publish_gate(c) = 'candidate was not vetted', 'not vetted';
  update signal_candidates set vetted_at = now(), reviewed_by = null where id = c;
  assert publish_gate(c) = 'candidate was not vetted', 'no reviewer';
  assert (select count(*) from signals) = before_n, 'no signal was created by any bad row';
end $$;

-- test: levels that collapse at the asset's decimals, or miss the 1.5 ATR / 1R-2R-3R design, are refused
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid;
begin
  c := doon_fixture_helpers.gate_fixture('buy', 100, 99.97, 100.03, 100.06, 100.09, 0.02);
  update assets set price_decimals = 1 where symbol = 'DOGE/USDT';
  assert publish_gate(c) like 'levels would show as equal%', 'collision: ' || coalesce(publish_gate(c), 'pass');
  c := doon_fixture_helpers.gate_fixture('buy', 100, 97, 103, 105, 108, 2);
  assert publish_gate(c) like 'levels do not follow the design%', 'RR 1.5/2.5 instead of 2/3: ' || coalesce(publish_gate(c), 'pass');
  c := doon_fixture_helpers.gate_fixture('buy', 100, 96, 104, 108, 112, 2);
  assert publish_gate(c) like 'levels do not follow the design%', '2 ATR stop instead of 1.5: ' || coalesce(publish_gate(c), 'pass');
end $$;

-- test: a candidate published too long after its candle closed is refused, with a limit per timeframe
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid; a uuid; stale_open timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  c := doon_fixture_helpers.gate_fixture();
  select id into a from assets where symbol = 'DOGE/USDT';
  update vetting_settings set value = '0.25' where key = 'max_publish_delay_fraction';
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',stale_open,100,101,99,100,'fixture',true,stale_open + interval '1 hour');
  update signal_candidates set candle_open_time = stale_open where id = c;
  assert publish_gate(c) like 'too late%', 'a candle that closed two hours ago is too late for 1h: ' || coalesce(publish_gate(c), 'pass');
  update vetting_settings set value = '5' where key = 'max_publish_delay_fraction';
  assert coalesce(publish_gate(c), '') not like 'too late%', 'the limit is configurable';
end $$;

-- test: price already at the stop or at target 1 since the candle closed is refused
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid; a uuid; t0 timestamptz := date_trunc('hour', now()) - interval '2 hours';
begin
  c := doon_fixture_helpers.gate_fixture();
  select id into a from assets where symbol = 'DOGE/USDT';
  update vetting_settings set value = '5' where key = 'max_publish_delay_fraction';
  delete from candles where asset_id = a and timeframe = '1h';
  update signal_candidates set candle_open_time = t0 where id = c;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char(t0 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 104, 'l', 99.5, 'c', 102, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert publish_gate(c) = 'price has already reached target 1', 'target 1 already hit: ' || coalesce(publish_gate(c), 'pass');
  update candles set high = 101, low = 96.5, close = 100 where asset_id = a and timeframe = '1h' and open_time = t0 + interval '1 hour';
  assert publish_gate(c) = 'price has already reached the stop', 'stop already hit: ' || coalesce(publish_gate(c), 'pass');
  update candles set high = 101, low = 99.5, close = 100 where asset_id = a and timeframe = '1h' and open_time = t0 + interval '1 hour';
  assert publish_gate(c) is null, 'nothing reached: ' || coalesce(publish_gate(c), 'pass');
  -- a fresh live quote far from the entry refuses it, a close one allows it
  insert into latest_prices (asset_id, price, fetched_at, observed_at, is_sample) values (a, 100.2, now(), now(), false);
  assert publish_gate(c) is null, 'live price close to the entry';
  update latest_prices set price = 102.5 where asset_id = a;
  assert publish_gate(c) like 'the current price is more than%', 'live price too far: ' || coalesce(publish_gate(c), 'pass');
end $$;

-- test: a candle jump is only published once the next candle confirms it; other markets need a recent price
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid; a uuid; t0 timestamptz := date_trunc('hour', now()) - interval '2 hours'; ts text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  c := doon_fixture_helpers.gate_fixture();
  select id into a from assets where symbol = 'DOGE/USDT';
  update vetting_settings set value = '5' where key = 'max_publish_delay_fraction';
  delete from candles where asset_id = a and timeframe = '1h';
  update signal_candidates set candle_open_time = t0 where id = c;
  -- an 8 ATR candle with no later candle
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t0 at time zone 'UTC', ts), 'o', 100, 'h', 115, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert publish_gate(c) like 'the candle jumped%', 'a jump with no confirming candle is refused: ' || coalesce(publish_gate(c), 'pass');
  -- a next candle that closes near it confirms it
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', ts), 'o', 100, 'h', 101, 'l', 99.5, 'c', 100.4, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert publish_gate(c) is null, 'confirmed by the next candle: ' || coalesce(publish_gate(c), 'pass');
  -- a next candle that snaps back (a bad tick) does not
  update candles set open = 100, high = 100.5, low = 90, close = 90 where asset_id = a and timeframe = '1h' and open_time = t0 + interval '1 hour';
  assert publish_gate(c) like 'the candle jumped%', 'a snap-back is not a confirmation: ' || coalesce(publish_gate(c), 'pass');
end $$;

-- test: kill switches stop new publishing per rule and per timeframe, and nothing else
create or replace function doon_fixture_helpers.gate_fixture(p_dir text default 'buy', p_entry numeric default 100, p_stop numeric default 97,
  p_tp1 numeric default 103, p_tp2 numeric default 106, p_tp3 numeric default 109, p_atr numeric default 2, p_rule text default 'ema_cross')
returns uuid language plpgsql as $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false, price_decimals = 5 where id = a;
  update vetting_settings set value = '0.99' where key = 'max_publish_delay_fraction';
  delete from latest_prices where asset_id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref,
                                 status, reviewed_by, reviewed_at, vetted_at)
  values (a, p_dir::direction, p_entry, p_stop, p_tp1, p_tp2, p_tp3, '1h', p_rule, t, p_atr, 'x', 'accepted', 'test', now(), now()) returning id into c;
  return c;
end $$;
do $$
declare c uuid; d uuid;
begin
  update vetting_settings set value = 'true' where key like 'rule_enabled:%';
  c := doon_fixture_helpers.gate_fixture('buy', 100, 97, 103, 106, 109, 2, 'breakout');
  assert publish_gate(c) is null, 'on by default';
  update vetting_settings set value = 'false' where key = 'rule_enabled:breakout';
  assert publish_gate(c) like 'publishing is switched off for the breakout rule', 'breakout off';
  update signal_candidates set rule = 'ema_cross' where id = c;
  assert publish_gate(c) is null, 'ema_cross is unaffected';
  update vetting_settings set value = 'false' where key = 'timeframe_enabled:1h';
  assert publish_gate(c) like 'publishing is switched off for the 1h timeframe', '1h off';
  update vetting_settings set value = 'true' where key = 'timeframe_enabled:1h';
  update vetting_settings set value = 'true' where key = 'rule_enabled:breakout';
  assert publish_gate(c) is null, 'back on';
end $$;

-- test: a qualified fixture helper is callable without shadowing an unqualified application function
create function doon_fixture_helpers.results_metrics(jsonb) returns jsonb
language sql as $$ select '{"fixture_shadow":true}'::jsonb $$;

do $$
declare input jsonb := '[]';
begin
  assert doon_fixture_helpers.results_metrics(input) = '{"fixture_shadow":true}'::jsonb,
    'the qualified helper is callable';
  assert public.results_metrics(input) is distinct from doon_fixture_helpers.results_metrics(input),
    'the helper and application results are distinguishable';
  assert results_metrics(input) is not distinct from public.results_metrics(input),
    'unqualified calls resolve to the application function';
end $$;

-- test: an otherwise eligible forex candidate rejects only the stale reference quote
do $$
declare c uuid; a uuid; decision_at timestamptz := '2026-11-24 15:05Z'; t timestamptz := '2026-11-24 14:00Z';
begin
  insert into assets (symbol, name, asset_class, kind, price_decimals)
  values ('TEST111-FOREX', 'Synthetic forex quote', 'forex', 'spot', 5) returning id into a;
  insert into signal_candidates (asset_id, direction, timeframe, rule, candle_open_time, entry_price, stop_loss,
    tp1, tp2, tp3, atr, status, reviewed_by, reviewed_at, vetted_at, source_ref)
  values (a, 'buy', '1h', 'ema_cross', t, 100, 97, 103, 106, 109, 2, 'accepted', 'fixture', decision_at,
    decision_at, 'verified-forex-quote') returning id into c;
  update vetting_settings set value = '0.25' where key = 'max_publish_delay_fraction' and asset_class is null;
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,101,99,100,'fixture',true,t + interval '1 hour');
  assert market_open_at('forex', 'spot', decision_at);
  assert not asset_data_unavailable(a, decision_at);
  assert decision_at between t + interval '1 hour' and t + interval '1 hour 15 minutes';
  insert into latest_prices (asset_id,price,fetched_at,observed_at,is_sample)
  values (a,100,decision_at,decision_at - interval '120 minutes 1 second',false);
  assert publish_gate_at(c, decision_at) = 'no recent price to check this signal against';
  update latest_prices set observed_at = decision_at - interval '1 minute' where asset_id = a;
  assert publish_gate_at(c, decision_at) is null, 'the same candidate passes with only its quote evidence refreshed';
end $$;
