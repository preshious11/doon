-- test: a candidate from a switched-off rule is refused at vetting, before it can count toward the hourly limit
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; why text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  delete from signal_candidates where asset_id = a;
  update vetting_settings set value = 'false' where key = 'rule_enabled:breakout' and asset_class is null;
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'breakout', t, 2, 'x') returning id into c;
  why := vet_candidate(c);
  assert why = 'not published: publishing is switched off for the breakout rule', 'switched-off rule refused first: ' || coalesce(why, 'pass');
  update signal_candidates set rule = 'ema_cross', source_ref = 'y' where id = c;
  why := vet_candidate(c);
  assert coalesce(why, '') not like '%switched off%', 'an enabled rule is not refused for that reason: ' || coalesce(why, 'pass');
end $$;
