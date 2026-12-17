-- test: entry price within 50% of current price passes
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  -- candle close = 100; entry = 100 (0% drift) → passes
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object(
    't', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'sanity_ok') returning id into c;
  assert vet_candidate(c) is null, 'within-range entry should pass, got: ' || coalesce(vet_candidate(c), '');
end $$;

-- test: entry price more than 50% from current price is rejected
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  -- candle close = 0.87; entry = 1.87 → (1.87-0.87)/0.87 = 115% > 50% → rejected
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object(
    't', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 0.87, 'h', 0.88, 'l', 0.86, 'c', 0.87, 'v', 1)));
  -- Use stop/tp values scaled to 0.87 price so only the entry sanity check fires
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 1.87, 1.81, 1.93, 1.99, 2.05, '1h', 'ema_cross', t, 0.02, 'sanity_bad') returning id into c;
  why := vet_candidate(c);
  assert why like 'entry price is%from current price%', 'expected entry-sanity rejection, got: ' || coalesce(why, 'pass');
end $$;

-- test: max_entry_pct_from_price setting can be tightened per asset class
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text; old_val text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  -- Tighten the crypto-class limit to 10% temporarily
  select value into old_val from vetting_settings where key = 'max_entry_pct_from_price' and asset_class = 'crypto';
  insert into vetting_settings (key, value, asset_class)
  values ('max_entry_pct_from_price', '10', 'crypto')
  on conflict (key, asset_class) do update set value = '10';

  -- candle close = 100; entry = 115 → 15% > 10% → rejected with tighter limit
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object(
    't', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 115, 112, 118, 121, 124, '1h', 'ema_cross', t, 2, 'sanity_tight') returning id into c;
  why := vet_candidate(c);
  assert why like 'entry price is%from current price%exceeds 10%', 'tight-limit rejection should mention 10%, got: ' || coalesce(why, 'pass');

  -- Restore
  if old_val is null then
    delete from vetting_settings where key = 'max_entry_pct_from_price' and asset_class = 'crypto';
  else
    update vetting_settings set value = old_val where key = 'max_entry_pct_from_price' and asset_class = 'crypto';
  end if;
end $$;
