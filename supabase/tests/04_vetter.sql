-- Shared fixture: a clean crypto asset with a fresh final candle, and a helper to make candidates.
-- test: a good candidate passes every check
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  delete from signals where asset_id = a and false;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  assert vet_candidate(c) is null, 'should pass, got: ' || coalesce(vet_candidate(c), '');
end $$;

-- test: reward to risk below 1.5 at TP2 is rejected
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 101, 103, 105, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  why := vet_candidate(c);
  assert why like 'reward to risk%', 'expected reward-to-risk rejection, got: ' || coalesce(why, 'pass');
end $$;

-- test: a stop that is too tight or too wide for the ATR is rejected
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 99.9, 101, 103, 105, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  why := vet_candidate(c);
  assert why like 'stop distance%', 'tight stop: ' || coalesce(why, 'pass');
  update signal_candidates set stop_loss = 80, tp1 = 120, tp2 = 140, tp3 = 160 where id = c;
  why := vet_candidate(c);
  assert why like 'stop distance%', 'wide stop: ' || coalesce(why, 'pass');
end $$;

-- test: stale assets, old candidates and moved prices are rejected
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  update assets set is_stale = true, stale_reason = 'test' where id = a;
  assert vet_candidate(c) like 'asset data is stale%', 'stale asset';
  update assets set is_stale = false where id = a;
  update signal_candidates set candle_open_time = t - interval '10 hours' where id = c;
  assert vet_candidate(c) like 'candidate is too old%', 'old candidate';
  update signal_candidates set candle_open_time = t, entry_price = 90, stop_loss = 87, tp1 = 93, tp2 = 96, tp3 = 99 where id = c;
  assert vet_candidate(c) like 'price has moved%', 'drifted price: ' || coalesce(vet_candidate(c), 'pass');
end $$;

-- test: market closed rejects a stock candidate
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'AAPL';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  why := vet_candidate(c);
  if not market_open_at('stock', 'spot', now()) then assert why = 'market is closed', 'expected market closed, got ' || coalesce(why, 'pass'); end if;
end $$;

-- test: an existing open signal on the same asset (any timeframe) blocks a new one in either direction; cooldown and the overall cap also block
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; c4 uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text; src uuid;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a, 'sell', '1h', 100, 103, 97, 'active', false, now());
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  assert vet_candidate(c) like 'this asset already has an open signal%', 'opposite active signal: ' || coalesce(vet_candidate(c), 'pass');
  -- one open signal per asset: a different timeframe is blocked too
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '4h', 'breakout', t, 2, 'x4') returning id into c4;
  assert vet_candidate(c4) like 'this asset already has an open signal%', 'other timeframe: ' || coalesce(vet_candidate(c4), 'pass');
  delete from signal_candidates where id = c4;
  update signals set status = 'stopped', closed_at = now() where asset_id = a and not is_sample;
  assert vet_candidate(c) like 'asset is in its cooldown period%', 'cooldown: ' || coalesce(vet_candidate(c), 'pass');
  update signals set published_at = now() - interval '2 days' where asset_id = a and not is_sample;
  assert vet_candidate(c) is null, 'passes after the cooldown: ' || coalesce(vet_candidate(c), '');
  update vetting_settings set value = '0' where key = 'max_active_signals';
  assert vet_candidate(c) like 'the maximum number of active signals%', 'cap reached';
end $$;

-- test: nothing is published without approval, and approval publishes exactly one signal with an audit trail
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; n int; sid uuid;
begin
  select id into a from assets where symbol = 'SOL/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = 'false' where key = 'auto_publish';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'because') returning id into c;
  begin perform approve_candidate(c, 'tester'); assert false, 'approving before vetting must fail'; exception when others then assert sqlerrm like '%not waiting for review%', sqlerrm; end;
  perform vet_pending();
  assert (select vetted_at is not null from signal_candidates where id = c), 'vetted';
  perform publish_approved();
  select count(*) into n from signals where candidate_id = c;
  assert n = 0, 'nothing published before approval';
  perform approve_candidate(c, 'tester');
  perform publish_approved();
  perform publish_approved();
  select count(*) into n from signals where candidate_id = c;
  assert n = 1, 'exactly one signal after approval, got ' || n;
  select id into sid from signals where candidate_id = c;
  assert (select status = 'active' and not is_sample and rule = 'ema_cross' and reward_to_risk = 2.00 from signals where id = sid), 'signal fields';
  assert (select count(*) from signal_events where signal_id = sid and kind = 'published') = 1, 'published event written';
  assert (select published_signal_id = sid from signal_candidates where id = c), 'candidate links to its signal';
end $$;

-- test: auto_publish promotes vetted candidate directly without manual approval
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; n int; sid uuid;
begin
  select id into a from assets where symbol = 'SOL/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = 'true' where key = 'auto_publish';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'auto-pub because') returning id into c;
  perform vet_pending();
  select count(*) into n from signals where candidate_id = c;
  assert n = 1, 'auto_publish must promote candidate directly, got: ' || n;
  select id into sid from signals where candidate_id = c;
  assert (select status = 'active' and not is_sample from signals where id = sid), 'active real signal created';
  assert (select published_signal_id = sid from signal_candidates where id = c), 'candidate linked to signal';
end $$;

-- test: a rejected candidate is never published
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'XRP/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = 'false' where key = 'auto_publish';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  perform vet_pending();
  perform reject_candidate(c, 'tester', 'not convinced');
  perform publish_approved();
  assert (select count(*) from signals where candidate_id = c) = 0, 'rejected must not publish';
  assert (select rejection_reason from signal_candidates where id = c) = 'reviewer: not convinced', 'reason recorded';
end $$;

-- test: approving a candidate whose candle is long past is not published
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '10 hours';
begin
  select id into a from assets where symbol = 'XRP/USDT';
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from signal_candidates where asset_id = a;
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, status, vetted_at, reviewed_by, reviewed_at)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'accepted', now(), 'tester', now()) returning id into c;
  perform publish_approved();
  assert (select count(*) from signals where candidate_id = c) = 0, 'a late approval must not publish';
  assert (select rejection_reason like 'not published: too late%' from signal_candidates where id = c), 'reason recorded';
end $$;

-- test: correlation caps still work when they are set (they are deliberately loose in production)
do $$
declare a1 uuid; a2 uuid; a3 uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a1 from assets where symbol = 'BTC/USDT';
  select id into a2 from assets where symbol = 'ETH/USDT';
  select id into a3 from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id in (a1, a2, a3);
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = '1' where key = 'max_published_per_class_hour';
  update vetting_settings set value = '2' where key = 'max_active_per_class_dir';
  delete from candles where asset_id = a3 and timeframe = '1h';
  delete from signal_candidates where asset_id = a3;
  perform upsert_candles(a3, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a3, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;

  -- One published this hour already blocks a second in the same asset class.
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a1, 'sell', '1h', 100, 103, 97, 'active', false, now());
  why := vet_candidate(c);
  assert why like 'max new published signals per hour%', 'expected hourly cap, got: ' || coalesce(why, 'pass');

  -- Move that published signal to 2 hours ago and add a second buy in same class -> hits max 2 active per class+direction.
  perform set_config('doon.audited_override', 'on', true); -- test fixture only: production code never does this
  update signals set direction = 'buy', entry_price = 100, stop_loss = 97, tp1 = 103, tp2 = 106, tp3 = 109, published_at = now() - interval '2 hours' where asset_id = a1 and not is_sample;
  perform set_config('doon.audited_override', 'off', true);
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (a2, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '2 hours');
  why := vet_candidate(c);
  assert why like 'max active signals for crypto buy%', 'expected class+dir cap, got: ' || coalesce(why, 'pass');
end $$;

-- test: approval gate refuses if latest final candle is > 0.5 ATR from entry
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = 'false' where key = 'auto_publish';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char((t - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t - interval '1 hour', 2, 'x') returning id into c;
  perform vet_pending();
  -- Move latest final candle (at t = 1h ago, so is_final = true) by 1.5 (> 0.5 * ATR=2 = 1.0)
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101.5, 'h', 102, 'l', 101, 'c', 101.5, 'v', 1)));
  begin
    perform approve_candidate(c, 'tester');
    assert false, 'stale approval must fail';
  exception when others then
    assert sqlerrm like '%more than 0.5 ATR%', 'unexpected error: ' || sqlerrm;
  end;
end $$;
