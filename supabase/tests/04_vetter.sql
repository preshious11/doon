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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%';
do $$
declare a uuid; c uuid; c4 uuid; sid uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  assert found, 'DOGE fixture asset exists';
  assert not exists (select 1 from signals where not is_sample), 'expected a clean signal baseline';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  assert found, '1h candidate inserted';

  -- Roll back the recent signal after checking both open-signal rejections and the cooldown.
  begin
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
    values (a, 'sell', '1h', 100, 103, 97, 'active', false, now()) returning id into sid;
    assert found, 'recent signal inserted';
    why := vet_candidate(c);
    assert why = 'this asset already has an open signal', 'opposite active signal: ' || coalesce(why, 'pass');
    insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
    values (a, 'buy', 100, 97, 103, 106, 109, '4h', 'breakout', t, 2, 'x4') returning id into c4;
    assert found, '4h candidate inserted';
    why := vet_candidate(c4);
    assert why = 'this asset already has an open signal', 'other timeframe: ' || coalesce(why, 'pass');
    delete from signal_candidates where id = c4;
    assert found, '4h candidate removed';
    update signals set status = 'stopped', closed_at = now() where id = sid and status = 'active';
    assert found, 'recent active signal closed';
    why := vet_candidate(c);
    assert why = 'asset is in its cooldown period after its last signal', 'cooldown: ' || coalesce(why, 'pass');
    raise exception using errcode = 'Z0406', message = 'roll back recent cooldown fixture';
  exception when sqlstate 'Z0406' then
    if sqlerrm <> 'roll back recent cooldown fixture' then raise; end if;
  end;
  assert sid is not null and not exists (select 1 from signals where id = sid), 'recent signal rolled back';

  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, closed_at)
  values (a, 'sell', '1h', 100, 103, 97, 'stopped', false, now() - interval '2 days', now());
  assert found, 'aged closed signal inserted';
  why := vet_candidate(c);
  assert why is null, 'passes after the cooldown: ' || why;
  update vetting_settings set value = '0' where key = 'max_active_signals' and asset_class is null;
  assert found, 'overall active cap set';
  why := vet_candidate(c);
  assert why = 'the maximum number of active signals is reached', 'cap reached: ' || coalesce(why, 'pass');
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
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
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',t,100,101,99,100,'fixture',true,t + interval '1 hour');
  perform publish_approved();
  assert (select count(*) from signals where candidate_id = c) = 0, 'a late approval must not publish';
  assert (select rejection_reason like 'not published: too late%' from signal_candidates where id = c), 'reason recorded';
end $$;

-- test: correlation caps still work when they are set (they are deliberately loose in production)
do $$
declare a1 uuid; a2 uuid; a3 uuid; c uuid; sid uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text; matched int;
begin
  select id into a1 from assets where symbol = 'BTC/USDT';
  select id into a2 from assets where symbol = 'ETH/USDT';
  select id into a3 from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id in (a1, a2, a3);
  get diagnostics matched = row_count;
  assert matched = 3, 'BTC, ETH and DOGE fixture assets exist';
  assert not exists (select 1 from signals where not is_sample), 'expected a clean signal baseline';
  update vetting_settings set value = '1' where key = 'max_published_per_class_hour' and asset_class is null;
  assert found, 'hourly cap set';
  update vetting_settings set value = '2' where key = 'max_active_per_class_dir' and asset_class is null;
  assert found, 'class and direction cap set';
  delete from candles where asset_id = a3 and timeframe = '1h';
  delete from signal_candidates where asset_id = a3;
  perform upsert_candles(a3, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a3 and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a3, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x') returning id into c;
  assert found, 'DOGE candidate inserted';

  -- One published this hour already blocks a second in the same asset class.
  begin
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
    values (a1, 'sell', '1h', 100, 103, 97, 'active', false, now()) returning id into sid;
    assert found, 'hourly cap signal inserted';
    why := vet_candidate(c);
    assert why = 'max new published signals per hour for crypto reached (1)', 'expected hourly cap, got: ' || coalesce(why, 'pass');
    raise exception using errcode = 'Z0411', message = 'roll back hourly cap fixture';
  exception when sqlstate 'Z0411' then
    if sqlerrm <> 'roll back hourly cap fixture' then raise; end if;
  end;
  assert sid is not null and not exists (select 1 from signals where id = sid), 'hourly cap signal rolled back';

  -- Two buys in the same class, both published outside the hourly window.
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (a1, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '2 hours'),
         (a2, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '2 hours');
  get diagnostics matched = row_count;
  assert matched = 2, 'both active buy signals inserted';
  why := vet_candidate(c);
  assert why = 'max active signals for crypto buy reached (2)', 'expected class+dir cap, got: ' || coalesce(why, 'pass');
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
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t - interval '1 hour', 2, 'x') returning id into c;
  perform vet_pending();
  -- Move latest final candle (at t = 1h ago, so is_final = true) by 1.5 (> 0.5 * ATR=2 = 1.0)
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101.5, 'h', 102, 'l', 101, 'c', 101.5, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  begin
    perform approve_candidate(c, 'tester');
    assert false, 'stale approval must fail';
  exception when others then
    assert sqlerrm like '%more than 0.5 ATR%', 'unexpected error: ' || sqlerrm;
  end;
end $$;
