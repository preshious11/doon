-- test: observation ordering and refresh preserve event time and instrument identity
do $$
declare a uuid; etf uuid; obs timestamptz := now() - interval '3 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  select id into etf from assets where symbol = 'USO';
  assert write_market_quote(a, 101, null, obs, now(), 'fixture');
  assert not write_market_quote(a, 90, null, obs - interval '1 minute', now(), 'fixture');
  assert not write_market_quote(a, 90, null, obs, now(), 'fixture');
  update latest_prices set checked_at = clock_timestamp() where asset_id = a;
  assert (select observed_at = obs and price = 101 and fetched_at > observed_at from latest_prices where asset_id = a);
  assert upsert_external_quote_and_candidate(etf, 12, null, null, null, null) is null;
  assert not store_finnhub_stock_quote(etf, 'WTI', 12, null, extract(epoch from obs)::bigint, now());
  assert (select observed_at is null from latest_prices where asset_id = etf);
  assert not write_market_quote(a, 90, null, null, now(), 'fixture');
  assert not write_market_quote(a, 90, null, now() + interval '1 minute', now(), 'fixture');
end $$;

-- test: Binance batch handles duplicate, future, malformed and nonpositive rows while preserving closed evidence
do $$
declare a uuid; sym text; ts timestamptz := date_trunc('hour', now()) - interval '4 hours';
  ms bigint := extract(epoch from ts)::bigint * 1000; rows jsonb;
begin
  select id, quote_symbol into a, sym from assets where symbol = 'DOGE/USDT';
  delete from candles where asset_id = a;
  rows := jsonb_build_array(
    jsonb_build_array(ms, 10, 11, 9, 10, 1, ms + 3599999),
    jsonb_build_array(ms, 10, 11, 9, 10, 1, ms + 3599999),
    jsonb_build_array(ms + 3600000, 10, 11, 9, 10, 1, ms + 7199999),
    jsonb_build_array(ms - 3600000, 0, 0, 0, 0, 1, ms - 1),
    jsonb_build_array(ms - 7200000, 'NaN', 11, 9, 10, 1, ms - 3600001),
    jsonb_build_array(ms - 10800000, 10, 9, 7, 10, 1, ms - 7200001),
    jsonb_build_array(ms + 86400000, 10, 11, 9, 10, 1, ms + 89999999),
    jsonb_build_array('oops', 10, 11, 9, 10, 1, 1),
    jsonb_build_array(null, 10, 11, 9, 10, 1, 1));
  assert accept_candle_response(a, 'binance', '1h', sym, now(), now(), rows) = 1;
  assert (select count(*) = 1 and max(validated_close_at) = ts + interval '1 hour' from candles where asset_id = a);
  perform refresh_asset_quote(a);
  assert (select observed_at = ts + interval '1 hour' and response_arrived_at = now() from latest_prices where asset_id = a);
end $$;

-- test: delayed forming responses, Gate finality, and conflicting immutable candles
do $$
declare a uuid; sym text; ts timestamptz := date_trunc('hour', now()) - interval '3 hours';
  sec bigint := extract(epoch from ts)::bigint; rows jsonb;
begin
  select id, quote_symbol into a, sym from assets where symbol = 'SATS/USDT';
  delete from candles where asset_id = a;
  rows := jsonb_build_array(jsonb_build_array(sec, 40, 10, 11, 9, 10, 1, false));
  assert accept_candle_response(a, 'gate', '1h', sym, ts + interval '30 minutes', now(), rows) = 0;
  rows := jsonb_build_array(jsonb_build_array(sec, 40, 10, 11, 9, 10, 1, true));
  assert accept_candle_response(a, 'gate', '1h', sym, now(), now(), rows) = 1;
  rows := jsonb_build_array(jsonb_build_array(sec, 40, 11, 11, 9, 10, 1, true));
  assert accept_candle_response(a, 'gate', '1h', sym, now(), now(), rows) = 0;
  assert (select close = 10 from candles where asset_id = a and open_time = ts);
  assert exists (select 1 from candle_final_conflicts where asset_id = a and open_time = ts and provider = 'gate');
end $$;

-- test: Bybit requires the requested spot symbol and a post-close snapshot containing a later bar
do $$
declare a uuid; sym text; ts timestamptz := date_trunc('hour', now()) - interval '3 hours';
  ms bigint := extract(epoch from ts)::bigint * 1000; provider_bars jsonb; payload jsonb;
begin
  select id, quote_symbol into a, sym from assets where symbol = 'DOGE/USDT';
  delete from candles where asset_id = a;
  provider_bars := jsonb_build_array(jsonb_build_array(ms, 10, 11, 9, 10, 1),
    jsonb_build_array(ms + 3600000, 10, 11, 9, 10, 1));
  payload := jsonb_build_object('retCode', 0, 'result',
    jsonb_build_object('category', 'spot', 'symbol', 'BTCUSDT', 'list', provider_bars));
  assert accept_candle_response(a, 'bybit', '1h', sym, now(), now(), payload) = 0;
  payload := jsonb_set(payload, '{result,symbol}', to_jsonb(upper(sym)));
  assert accept_candle_response(a, 'bybit', '1h', sym, ts + interval '30 minutes', now(), payload) = 0;
  assert accept_candle_response(a, 'bybit', '1h', sym, now(), now(), payload) = 1;
end $$;

-- test: derived four-hour candle requires every aligned slot with final evidence
do $$
declare a uuid; ts timestamptz := '2026-09-15 08:00Z';
begin
  select id into a from assets where symbol = 'EUR/USD';
  ts := date_bin(interval '4 hours', now(), timestamptz '2000-01-01 00:00Z') - interval '4 days';
  delete from candles where asset_id = a;
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final, validated_close_at, response_arrived_at)
  select a, '1h', ts + n * interval '1 hour', 10, 11, 9, 10, 1, 'fixture', true,
    ts + (n + 1) * interval '1 hour', now() from generate_series(0, 2) n;
  assert build_derived_4h(a) = 0;
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
  values (a, '1h', ts + interval '3 hours', 10, 11, 9, 10, 1, 'fixture', false);
  assert build_derived_4h(a) = 0;
  update candles set is_final = true, validated_close_at = ts + interval '4 hours', response_arrived_at = now()
  where asset_id = a and open_time = ts + interval '3 hours';
  assert build_derived_4h(a) = 1;
  assert build_derived_4h(a) = 0;
end $$;

-- test: missing outcome candle blocks the cursor, then historical fill resolves exactly once
do $$
declare a uuid; s uuid; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,expires_at)
  values (a,'buy','1h',100,97,103,106,109,'active',false,t,t + interval '2 hours') returning id into s;
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t + interval '1 hour',100,110,99,109,'fixture',true,t + interval '2 hours');
  perform track_outcomes();
  assert (select market_data_pending_reason is not null and last_checked_candle is null and status = 'active' from signals where id = s);
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,101,96,97,'fixture',true,t + interval '1 hour');
  perform track_outcomes();
  assert (select status = 'stopped' and closed_at = t + interval '1 hour' from signals where id = s);
  perform track_outcomes();
  assert (select count(*) = 1 from signal_events where signal_id = s and kind = 'stopped');
  assert not exists (select 1 from signal_events where signal_id = s and kind = 'tp1_hit');
end $$;

-- test: cache write time cannot activate a crypto entry, and a mark reports its own observation
do $$
declare a uuid; s uuid; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at)
  values (a,'buy','1h',100,97,103,106,109,'active',false,now() - interval '1 hour') returning id into s;
  assert write_market_quote(a, 98, null, now() - interval '30 minutes', now(), 'fixture');
  perform check_live_entries();
  assert (select entry_reached_at is null from signals where id = s);
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,101,96,97,'fixture',true,t + interval '1 hour');
  perform refresh_signal_marks();
  assert (select price = 97 and observed_at = t + interval '1 hour' from signal_marks where signal_id = s);
end $$;

-- test: approved session calendar covers daylight saving, early close and Sunday forex reopening
do $$
begin
  assert market_bar_close('stock', 'spot', '1h', '2026-11-27 17:30Z') = timestamptz '2026-11-27 18:00Z';
  assert market_bar_close('stock', 'spot', '1h', '2026-07-06 13:30Z') = timestamptz '2026-07-06 14:30Z';
  assert market_bar_close('stock', 'spot', '1h', '2026-07-06 14:00Z') is null;
  assert next_observed_bar('forex', 'spot', '1h', '2026-07-03 21:00Z') = timestamptz '2026-07-05 21:00Z';
  assert next_observed_bar('forex', 'spot', '1h', '2026-11-06 22:00Z') = timestamptz '2026-11-08 22:00Z';
  assert market_bar_close('forex', 'spot', '1d', '2026-07-06 00:00Z') is null;
end $$;


-- test: reopening waits for a validated candle, and a healthy instrument cannot mask a stale one
do $$
declare a uuid; b uuid;
begin
  select id into a from assets where symbol = 'EUR/USD';
  select id into b from assets where symbol = 'GBP/USD';
  delete from candles where asset_id in (a,b) and timeframe = '1h';
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h','2026-11-06 21:00Z',1,1,1,1,'fixture',true,'2026-11-06 22:00Z'),
         (b,'1h','2026-11-08 22:00Z',1,1,1,1,'fixture',true,'2026-11-08 23:00Z');
  assert asset_data_unavailable(a, '2026-11-08 22:05Z');
  assert asset_data_unavailable(a, '2026-11-08 23:05Z');
  assert not asset_data_unavailable(b, '2026-11-08 23:05Z');
end $$;


-- test: a partial expiry stays unresolved with only a pre-entry close and a fresh point quote
do $$
declare a uuid; s uuid; constraint_hit text; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
  cut timestamptz := t + interval '30 minutes'; closed_before bigint; diag record;
begin
  insert into assets(symbol,name,asset_class) values ('TEST111-PARTIAL','Synthetic partial expiry','crypto') returning id into a;
  select coalesce(sum(closed_count),0) into closed_before from signal_stats_global
    where period = 'all' and asset_class = 'all' and symbol = 'all';
  insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,entry_reached_at,expires_at)
  values (a,'buy','1h',100,97,103,106,109,'active',false,t,t + interval '5 minutes',cut) returning id into s;
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t - interval '1 hour',100,101,99,100,'fixture',true,t);
  assert write_market_quote(a, 101, null, cut - interval '1 minute', cut - interval '1 minute', 'fixture');
  perform track_outcomes();
  assert (select status = 'active' and result_r is null and expires_at = cut and last_checked_candle is null
    from signals where id = s), 'the price predates entry and the point quote cannot prove interval coverage';
  assert write_market_quote(a, 101, null, now() - interval '1 minute', now(), 'fixture');
  -- This bar would reach both the stop and TP1. Its extremes cannot be placed before the cutoff.
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,105,96,101,'fixture',true,t + interval '1 hour');
  perform track_outcomes();
  perform track_outcomes();
  assert (select status = 'active' and market_data_pending_reason = 'Outcome evidence does not cover settlement cutoff' from signals where id = s);
  assert not exists (select 1 from signal_events where signal_id = s);
  assert not exists (select 1 from notification_log where ref_id = s);
  assert (select coalesce(sum(closed_count),0) = closed_before from signal_stats_global
    where period = 'all' and asset_class = 'all' and symbol = 'all');
  select * into diag from operator_outcome_status;
  assert diag.unresolved_signals = 1;
  assert (diag.oldest_unresolved_signal ->> 'signal_id')::uuid = s;
  assert (diag.oldest_unresolved_signal ->> 'required_from')::timestamptz = t;
  assert (diag.oldest_unresolved_signal ->> 'required_until')::timestamptz = cut;
  assert (diag.oldest_unresolved_signal ->> 'cutoff')::timestamptz = cut;
  assert (diag.oldest_unresolved_signal ->> 'symbol') = 'TEST111-PARTIAL';
  assert (diag.oldest_unresolved_signal ->> 'timeframe') = '1h';
  assert not has_table_privilege('anon','operator_outcome_status','select');
  assert not has_table_privilege('authenticated','operator_outcome_status','select');
  assert not has_table_privilege('service_role','signal_outcome_evidence','select');
  assert not has_table_privilege('authenticated','signal_outcome_evidence','select');
  assert not has_function_privilege('authenticated','publish_gate_at(uuid,timestamptz)','execute');
  begin
    insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,status,is_sample)
    values (a,'buy','1h',100,97,103,'active',false);
    assert false, 'the unresolved signal retains the active asset slot';
  exception when unique_violation then
    get stacked diagnostics constraint_hit = constraint_name;
    assert constraint_hit = 'one_open_signal', 'active risk slot must be the failing constraint';
  end;
  set local role authenticated;
  begin
    perform * from public.operator_outcome_status;
    assert false, 'operator diagnostics must reject an app caller';
  exception when insufficient_privilege then
    assert sqlstate = '42501';
  end;
  reset role;
end $$;

-- test: missing entry evidence cannot cancel an expired signal and delayed complete coverage settles once
do $$
declare a uuid; s uuid; u uuid; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  insert into assets(symbol,name,asset_class) values ('TEST111-DELAY','Synthetic delayed expiry','crypto') returning id into a;
  insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,expires_at)
  values (a,'buy','1h',100,97,103,106,109,'active',false,t,t + interval '1 hour') returning id into s;
  perform track_outcomes();
  assert (select status = 'active' and entry_reached_at is null and market_data_pending_reason is not null from signals where id = s);
  insert into auth.users(email) values ('settlement-fixture@example.invalid') returning id into u;
  insert into user_markets(user_id,asset_class) values(u,'crypto') on conflict do nothing;
  update notification_settings set signal_updates = true where user_id = u;
  insert into notification_log(user_id,kind,ref_id,status,title,body)
    values (u,'new_signal',s,'sent','Fixture publication','Fixture publication');
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,102,99,101,'fixture',true,t + interval '1 hour'),
         (a,'1h',t + interval '1 hour',101,111,96,97,'fixture',true,t + interval '2 hours');
  perform track_outcomes();
  perform track_outcomes();
  assert (select status = 'expired' and closed_at = t + interval '1 hour' and market_data_pending_reason is null from signals where id = s);
  assert (select count(*) = 1 and min(price) = 101 from signal_events where signal_id = s and kind = 'expired');
  assert (select count(*) = 1 from signal_events where signal_id = s and kind = 'entry_reached');
  assert not exists (select 1 from signal_events where signal_id = s and kind in ('stopped','tp1_hit'));
  assert (select count(*) = 1 from notification_log where ref_id = s and user_id = u and kind = 'signal_update');
end $$;

-- test: an unentered signal with only a cutoff-straddling candle stays unresolved
do $$
declare a uuid; s uuid; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  insert into assets(symbol,name,asset_class) values ('TEST111-NOENTRY','Synthetic unconfirmed entry','crypto') returning id into a;
  insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,status,is_sample,published_at,expires_at)
  values (a,'buy','1h',100,97,103,'active',false,t,t + interval '30 minutes') returning id into s;
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,102,104,99,101,'fixture',true,t + interval '1 hour');
  perform track_outcomes();
  assert (select status = 'active' and entry_reached_at is null and market_data_pending_reason is not null from signals where id = s);
  assert not exists (select 1 from signal_events where signal_id = s);
end $$;
