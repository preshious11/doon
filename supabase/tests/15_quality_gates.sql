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
  insert into signal_events (signal_id, kind, price) select ref_id, 'entry_reached', 100 from notification_log where user_id = u1 and title like 'New %' limit 1;
  assert (select count(*) from notification_log where user_id = u1 and title like 'Entry reached:%') = 1, 'an entry alert is still sent after the new-setup limit';
end $$;
