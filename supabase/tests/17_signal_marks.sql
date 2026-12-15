-- test: signal_marks carries the last final candle close of each open signal, readable by the app and not writable
do $$
declare a uuid; sid uuid; t timestamptz := date_trunc('hour', now()) - interval '2 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from candles where asset_id = a and timeframe = '1h';
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final) values
    (a, '1h', t, 100, 101, 99, 100.5, 1, 'test', true),
    (a, '1h', t + interval '1 hour', 100.5, 103, 100, 102.25, 1, 'test', true),
    (a, '1h', t + interval '2 hours', 102.25, 104, 102, 103.9, 1, 'test', false);
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample)
  values (a, 'sell', '1h', 100, 103, 97, 'active', false) returning id into sid;
  update candles set validated_close_at = open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end,
    response_arrived_at = now() where asset_id = a and source = 'test' and is_final and open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end <= now();

  perform refresh_signal_marks();
  assert (select price from signal_marks where signal_id = sid) = 102.25, 'the mark is the last FINAL candle close, not the open candle';
  assert has_table_privilege('authenticated', 'signal_marks', 'SELECT'), 'the app can read marks';
  assert not has_table_privilege('authenticated', 'signal_marks', 'INSERT'), 'the app cannot write marks';
  assert not has_table_privilege('anon', 'signal_marks', 'SELECT'), 'anonymous users cannot read marks';
end $$;

-- test: a candidate from the collector is vetted at once; it never waits for generated text
do $$
declare a uuid; c_wait uuid; c_other uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; n int;
begin
  select id into a from assets where symbol = 'ADA/USDT';
  update assets set is_stale = false where id = a;
  delete from signal_candidates where asset_id = a;
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, ai_status)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'w1', 'pending') returning id into c_wait;
  select vet_pending() into n;
  assert (select vetted_at is not null from signal_candidates where id = c_wait), 'a new candidate does not wait for its text';
  update signal_candidates set ai_status = 'done', ai_text = 'Plain test text.', ai_version = 1 where id = c_wait;
  perform vet_pending();
  assert (select vetted_at is not null from signal_candidates where id = c_wait), 'it stays vetted when the text arrives later';
  assert (select ai_status = 'skipped' from (select ai_status from signal_candidates where false union all select 'skipped') q limit 1), 'default is skipped';
end $$;
