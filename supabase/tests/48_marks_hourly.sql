-- test: a daily signal's price mark follows the newest hourly candle, not the last daily candle
do $$
declare a uuid; sid uuid; t timestamptz := date_trunc('hour', now()) - interval '3 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from candles where asset_id = a and timeframe in ('1h', '1d');
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final) values
    (a, '1d', date_trunc('day', now()) - interval '4 days', 100, 101, 99, 100.5, 1, 'test', true),
    (a, '1h', t, 100.5, 102, 100, 101.5, 1, 'test', true),
    (a, '1h', t + interval '1 hour', 101.5, 103, 101, 102.25, 1, 'test', true);
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample)
  values (a, 'sell', '1d', 100, 103, 97, 'active', false) returning id into sid;
  update candles set validated_close_at = open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end,
    response_arrived_at = now() where asset_id = a and source = 'test' and is_final and open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end <= now();

  perform refresh_signal_marks();
  assert (select price from signal_marks where signal_id = sid) = 102.25, 'the daily signal shows the newest hourly price';
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
  values (a, '1h', t + interval '2 hours', 102.25, 104, 102, 103, 1, 'test', true);
  update candles set validated_close_at = open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end,
    response_arrived_at = now() where asset_id = a and source = 'test' and is_final;

  perform refresh_signal_marks();
  assert (select price from signal_marks where signal_id = sid) = 103, 'and follows each new hour';
end $$;
