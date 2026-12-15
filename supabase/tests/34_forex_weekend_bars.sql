-- test: weekend forex daily bars are recognised, and the newest weekend bar is never used as the bar to run the rules on
do $$
declare a uuid; sat timestamptz := date_trunc('week', now()) - interval '2 days'; ts text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  assert is_weekend_forex_bar('forex', '1d', timestamptz '2026-11-28 00:00+00'), 'Saturday 00:00';
  assert is_weekend_forex_bar('forex', '1d', timestamptz '2026-11-29 00:00+00'), 'Sunday 00:00';
  assert is_weekend_forex_bar('forex', '1d', timestamptz '2026-11-27 23:00+00'), 'a bar opening Friday 23:00 UTC is Saturday';
  assert not is_weekend_forex_bar('forex', '1d', timestamptz '2026-11-30 00:00+00'), 'Monday';
  assert not is_weekend_forex_bar('forex', '1d', timestamptz '2026-11-26 23:00+00'), 'Thursday 23:00 opens Friday';
  assert not is_weekend_forex_bar('crypto', '1d', timestamptz '2026-11-28 00:00+00'), 'crypto trades at weekends';
  assert not is_weekend_forex_bar('forex', '1h', timestamptz '2026-11-28 00:00+00'), 'only daily bars';
  select id into a from assets where asset_class = 'forex' and is_active limit 1;
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1d';
  delete from rule_runs where asset_id = a;
  perform upsert_candles(a, '1d', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((sat - interval '1 day') at time zone 'UTC', ts), 'o', 1, 'h', 1.1, 'l', 0.9, 'c', 1, 'v', 1),
    jsonb_build_object('t', to_char(sat at time zone 'UTC', ts), 'o', 1, 'h', 1.1, 'l', 0.9, 'c', 1, 'v', 1)));
  update candles set is_final = true where asset_id = a and timeframe = '1d';
  perform collect_candidates();
  assert not exists (select 1 from rule_runs where asset_id = a and timeframe = '1d' and candle_open_time = sat), 'the rules are not run on a Saturday bar';
  assert not exists (select 1 from rule_runs where asset_id = a and timeframe = '1d' and candle_open_time = sat - interval '1 day'), 'a weekday daily label without a validated close is unavailable';
end $$;
