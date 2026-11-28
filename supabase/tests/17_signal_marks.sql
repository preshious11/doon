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
  perform refresh_signal_marks();
  assert (select price from signal_marks where signal_id = sid) = 102.25, 'the mark is the last FINAL candle close, not the open candle';
  assert has_table_privilege('authenticated', 'signal_marks', 'SELECT'), 'the app can read marks';
  assert not has_table_privilege('authenticated', 'signal_marks', 'INSERT'), 'the app cannot write marks';
  assert not has_table_privilege('anon', 'signal_marks', 'SELECT'), 'anonymous users cannot read marks';
end $$;
