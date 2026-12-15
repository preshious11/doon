-- test: confirmation gate rejects trades against the 200-period trend and breakouts without volume or a strong close
do $$
declare h numeric[]; l numeric[]; c numeric[]; v numeric[]; i int; px numeric;
begin
  -- a steady uptrend of 230 bars; the last bar closes at its high on 3x the usual volume
  for i in 1..230 loop
    px := 100 + i * 0.5;
    h := h || (px + 0.4); l := l || (px - 0.4); c := c || px; v := v || 10::numeric;
  end loop;
  h[230] := c[230] + 0.1; l[230] := c[230] - 1; v[230] := 30;
  assert passes_confirmation('breakout', 'buy', h, l, c, v), 'with the trend, volume and a strong close a buy breakout passes';
  assert not passes_confirmation('breakout', 'sell', h, l, c, v), 'a sell against the uptrend is rejected';
  v[230] := 12;
  assert not passes_confirmation('breakout', 'buy', h, l, c, v), 'a breakout without 1.5x volume is rejected';
  v[230] := 30; h[230] := c[230] + 3; l[230] := c[230] - 1; -- closes only 25 percent up the bar's range: weak
  assert not passes_confirmation('breakout', 'buy', h, l, c, v), 'a weak close inside the bar is rejected';
  assert not passes_confirmation('ema_cross', 'buy', h[1:100], l[1:100], c[1:100], v[1:100]), 'fewer than 205 bars cannot confirm a trend';
end $$;

-- test: the performance view is for staff only and counts TP1, TP2 and TP3 by market
do $$
declare a uuid; before_n int; before_tp1 int;
begin
  assert not has_table_privilege('authenticated', 'signal_performance', 'select'), 'signed-in users must not read signal_performance';
  assert not has_table_privilege('anon', 'signal_performance', 'select'), 'anonymous users must not read signal_performance';
  select id into a from assets where symbol = 'DOGE/USDT';
  select published, reached_tp1 into before_n, before_tp1 from signal_performance where asset_class = 'crypto' and symbol = 'ALL' and rule = 'ALL' and timeframe = 'ALL' and direction = 'ALL';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, highest_tp, entry_reached_at, closed_at, result_r, rule, is_sample)
  values (a, 'buy', '4h', 100, 97, 103, 106, 109, 'tp3_hit', 3, now(), now(), 3, 'breakout', false);
  assert (select published from signal_performance where asset_class = 'crypto' and symbol = 'ALL' and rule = 'ALL' and timeframe = 'ALL' and direction = 'ALL') = coalesce(before_n, 0) + 1, 'a new signal is counted';
  assert (select reached_tp1 from signal_performance where asset_class = 'crypto' and symbol = 'ALL' and rule = 'ALL' and timeframe = 'ALL' and direction = 'ALL') = coalesce(before_tp1, 0) + 1, 'a TP3 signal also counts as TP1';
  assert (select reached_tp3 from signal_performance where asset_class = 'crypto' and symbol = 'DOGE/USDT' and rule = 'breakout' and timeframe = '4h' and direction = 'buy') >= 1, 'TP3 is counted for the slice';
end $$;

-- test: new-setup pushes stop at the daily limit per market, while entry and target alerts keep coming
do $$
declare u1 uuid; a uuid; sid uuid; i int;
begin
  select id into u1 from auth.users order by created_at limit 1;
  if u1 is null then return; end if;
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from notification_log where user_id = u1;
  insert into user_markets (user_id, asset_class) values (u1, 'crypto') on conflict (user_id, asset_class) do nothing;
  insert into notification_settings (user_id, new_signals, signal_updates, market_alerts) values (u1, true, true, true)
  on conflict (user_id) do update set new_signals = true, signal_updates = true;
  update alert_settings set value = '2' where key = 'daily_new_setup_pushes' and asset_class is null;
  for i in 1..4 loop
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample)
    values (a, 'buy', '1h', 100, 97, 103, 'cancelled', false) returning id into sid;
    insert into signal_events (signal_id, kind, price) values (sid, 'published', 100);
  end loop;
  assert (select count(*) from notification_log where user_id = u1 and title like 'New %') = 2, 'only 2 new-setup pushes are sent per market per day';
  insert into signal_events (signal_id, kind, price, note, occurred_at) select ref_id, 'entry_reached', 100, 'live price', now() + interval '30 minutes' from notification_log where user_id = u1 and title like 'New %' limit 1;
  assert (select count(*) from notification_log where user_id = u1 and title like 'Entry reached:%') = 1, 'an entry alert is still sent after the new-setup limit';
end $$;

-- test: live entry check marks a crypto signal entered only when fresh live price trades at the entry (a buy at or below it)
do $$
declare a uuid; s_in uuid; s_out uuid; s_stale uuid; n int;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  -- risk 3 so 1 ATR is 2 and the zone is 0.25 x 2 = 0.5
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 'active', false, now() - interval '1 minute') returning id into s_in;
  update latest_prices set price = 99.8, fetched_at = now(), observed_at = now(), observation_source = 'fixture', is_sample = false where asset_id = a;
  select check_live_entries() into n;
  assert (select entry_reached_at is not null from signals where id = s_in), 'price at or through a buy entry marks the entry reached';
  assert (select count(*) from signal_events where signal_id = s_in and kind = 'entry_reached' and note = 'live price') = 1, 'a live entry event is written';
  update signals set status = 'cancelled', closed_at = now() where id = s_in;

  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 'active', false, now() - interval '1 minute') returning id into s_out;
  update latest_prices set price = 101.5, fetched_at = now(), observed_at = now(), observation_source = 'fixture' where asset_id = a;
  perform check_live_entries();
  assert (select entry_reached_at is null from signals where id = s_out), 'price outside the zone does not mark the entry';
  update latest_prices set price = 100, fetched_at = now(), observed_at = now() - interval '1 hour' where asset_id = a;
  perform check_live_entries();
  assert (select entry_reached_at is null from signals where id = s_out), 'a stale price is ignored';
end $$;

-- test: without volume (forex, gold) a breakout needs a bar of at least 1.2 x ATR instead; with volume the volume rule still applies
do $$
declare h numeric[]; l numeric[]; c numeric[]; v numeric[]; i int; px numeric;
begin
  for i in 1..230 loop
    px := 100 + i * 0.5;
    h := h || (px + 0.4); l := l || (px - 0.4); c := c || px; v := v || null::numeric;
  end loop;
  -- ordinary bars are 0.8 wide (ATR about 0.9 to 1); make the last bar 2.2 wide and closing near its high
  h[230] := c[230] + 0.2; l[230] := c[230] - 2.0;
  assert passes_confirmation('breakout', 'buy', h, l, c, v), 'with no volume, a wide momentum bar passes';
  h[230] := c[230] + 0.1; l[230] := c[230] - 0.4;
  assert not passes_confirmation('breakout', 'buy', h, l, c, v), 'with no volume, an ordinary bar is rejected';
  assert not passes_confirmation('breakout', 'sell', h, l, c, v), 'against the trend is rejected with or without volume';
end $$;

-- test: gate_check names the failed rule, and the weekly gate report stores a replay that is closed to the app
do $$
declare h numeric[]; l numeric[]; c numeric[]; v numeric[]; i int; px numeric; before_n int; n int;
begin
  assert gate_check('ema_cross', 'buy', h, l, c, v) = 'under 205 bars of history', 'too little history is named';
  for i in 1..230 loop
    px := 100 + i * 0.5;
    h := h || (px + 0.4); l := l || (px - 0.4); c := c || px; v := v || 10::numeric;
  end loop;
  assert gate_check('ema_cross', 'sell', h, l, c, v) = 'against the 200-period trend', 'a counter-trend sell is named';
  assert gate_check('ema_cross', 'buy', h, l, c, v) is null, 'a with-trend buy passes';
  assert (gate_check('breakout', 'buy', h, l, c, v)) = 'breakout volume under 1.5x average', 'a flat-volume breakout is named';

  select count(*) into before_n from signal_gate_reports;
  select gate_replay_report() into n;
  assert n = 2, 'two report rows (last 7 days and all time) are written';
  assert (select count(*) from signal_gate_reports) = before_n + 2, 'rows are stored';
  assert (select passed + failed = total from signal_gate_reports where scope = 'all_time' order by created_at desc limit 1), 'pass plus fail equals total';
  assert not has_table_privilege('authenticated', 'signal_gate_reports', 'select'), 'signed-in users must not read the gate reports';
end $$;

-- test: candidates approved but not yet published count towards the daily limit and block a second signal on the same asset
do $$
declare a1 uuid; a2 uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; c_ok uuid; c_wait uuid; c_same uuid; today_n int; why text;
begin
  select id into a1 from assets where symbol = 'DOGE/USDT';
  select id into a2 from assets where symbol = 'ADA/USDT';
  update assets set is_stale = false where id in (a1, a2);
  update signals set status = 'cancelled', closed_at = now(), published_at = now() - interval '3 days' where not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from signal_candidates where asset_id in (a1, a2);
  delete from candles where asset_id in (a1, a2) and timeframe = '1h';
  perform upsert_candles(a1, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a1 and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform upsert_candles(a2, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a2 and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  select count(*) into today_n from signals s join assets a on a.id = s.asset_id
  where a.asset_class = 'crypto' and not s.is_sample and s.published_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  update vetting_settings set value = (today_n + 1)::text where key = 'max_published_per_class_day' and asset_class = 'crypto';
  update vetting_settings set value = '999' where key in ('max_published_per_class_hour', 'max_active_per_class_dir', 'max_active_signals');

  -- one candidate is approved but waiting to be published
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, status)
  values (a1, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'q1', 'accepted') returning id into c_ok;
  -- another asset in the same market: one slot is left in the day, but the waiting candidate has taken it
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a2, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'q2') returning id into c_wait;
  why := vet_candidate(c_wait);
  assert why like 'daily limit of new crypto signals reached%', 'a queued candidate must use up the daily limit: ' || coalesce(why, 'passed');
  -- a second candidate on the asset that is already waiting to publish is blocked
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a1, 'buy', 100, 97, 103, 106, 109, '4h', 'ema_cross', t, 2, 'q3') returning id into c_same;
  why := vet_candidate(c_same);
  assert why like 'this asset already has a signal about to be published%', 'same asset is blocked: ' || coalesce(why, 'passed');
  -- with room left in the day and nothing queued, the candidate passes
  update vetting_settings set value = '999' where key = 'max_published_per_class_day' and asset_class = 'crypto';
  update signal_candidates set status = 'rejected', rejection_reason = 'test' where id = c_ok;
  why := vet_candidate(c_wait);
  assert why is null, 'passes when nothing is queued and there is room: ' || coalesce(why, '');
end $$;

-- test: the nightly trim keeps deep hourly history for forex and gold, and 300 candles for other series
do $$
declare fx uuid; cr uuid; n_fx int; n_cr int; base timestamptz := date_trunc('hour', now()) - interval '4000 hours';
begin
  select id into fx from assets where symbol = 'EUR/USD';
  select id into cr from assets where symbol = 'DOGE/USDT';
  delete from candles where asset_id in (fx, cr) and timeframe = '1h';
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
  select a, '1h', base + i * interval '1 hour', 1, 1.1, 0.9, 1, 1, 'test', true
  from unnest(array[fx, cr]) a, generate_series(0, 1599) i;
  perform trim_old_candles();
  select count(*) into n_fx from candles where asset_id = fx and timeframe = '1h';
  select count(*) into n_cr from candles where asset_id = cr and timeframe = '1h';
  assert n_fx = 1500, 'forex hourly history keeps 1500, got ' || n_fx;
  assert n_cr = 300, 'other hourly history keeps 300, got ' || n_cr;
end $$;
