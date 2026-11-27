-- test: watchlist signal events queue new_signal and signal_update pushes, respect settings and daily cap
do $$
declare
  u1 uuid; u2 uuid; a_id uuid; sig_id uuid; cnt int;
begin
  select id into a_id from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a_id and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  select id into u1 from auth.users order by created_at limit 1;
  if u1 is null then return; end if;

  -- Clean user state in this rolled-back tx
  delete from notification_log where user_id = u1;
  delete from watchlist_items where user_id = u1;
  insert into watchlist_items (user_id, asset_id) values (u1, a_id);
  insert into user_markets (user_id, asset_class) values (u1, 'crypto')
  on conflict (user_id, asset_class) do nothing;
  insert into notification_settings (user_id, new_signals, signal_updates, market_alerts)
  values (u1, true, true, true)
  on conflict (user_id) do update set new_signals = true, signal_updates = true, market_alerts = true;

  -- 1. New signal published on watched asset -> queues new_signal push
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample)
  values (a_id, 'buy', '1h', 100, 97, 103, 'active', false) returning id into sig_id;
  insert into signal_events (signal_id, kind, price) values (sig_id, 'published', 100);
  assert (select count(*) from notification_log where user_id = u1 and kind = 'new_signal' and ref_id = sig_id and status = 'pending') = 1,
    'new_signal push must be queued for watched asset';

  assert (select body like 'Entry 100.%Stop 97.%TP1 103.%We will alert you when price reaches the entry.' from notification_log
          where user_id = u1 and kind = 'new_signal' and ref_id = sig_id limit 1),
    'new_signal push must carry entry, stop and TP1 and promise an entry alert';

  -- 1b. Price reaching the entry queues an "Entry reached" push with the levels
  insert into signal_events (signal_id, kind, price) values (sig_id, 'entry_reached', 100);
  assert (select count(*) from notification_log where user_id = u1 and ref_id = sig_id and title like 'Entry reached:%') = 1,
    'entry_reached must queue an Entry reached push for the watcher';
  delete from notification_log where user_id = u1 and title like 'Entry reached:%';

  -- 2. TP1 hit -> queues signal_update with "Consider moving your stop to entry."
  insert into signal_events (signal_id, kind, price) values (sig_id, 'tp1_hit', 103);
  assert (select body = 'Consider moving your stop to entry.' from notification_log
          where user_id = u1 and kind = 'signal_update' and ref_id = sig_id limit 1),
    'tp1_hit push must say Consider moving your stop to entry.';

  -- 3. Switching signal_updates off stops signal_update pushes
  update notification_settings set signal_updates = false where user_id = u1;
  insert into signal_events (signal_id, kind, price) values (sig_id, 'tp2_hit', 106);
  assert (select count(*) from notification_log where user_id = u1 and kind = 'signal_update' and ref_id = sig_id) = 1,
    'turning signal_updates off must stop further signal_update pushes';

  -- 4. Daily cap blocks pushes once daily_push_cap is reached
  update notification_settings set signal_updates = true where user_id = u1;
  update alert_settings set value = '2' where key = 'daily_push_cap';
  -- the cap holds back assets that are not on the watchlist; watched assets are never held back
  delete from watchlist_items where user_id = u1;
  insert into signal_events (signal_id, kind, price) values (sig_id, 'tp3_hit', 109);
  select count(*) into cnt from notification_log where user_id = u1 and status in ('pending', 'sent');
  assert cnt = 2, 'daily_push_cap=2 must block a 3rd push, got ' || cnt;
  -- 4b. The watchlist plays no part: a person who watches nothing still hears about every signal in their markets
  update alert_settings set value = '300' where key = 'daily_push_cap';
  delete from notification_log where user_id = u1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample)
  values (a_id, 'sell', '1h', 200, 206, 194, 'cancelled', false) returning id into sig_id;
  insert into signal_events (signal_id, kind, price) values (sig_id, 'published', 200);
  assert (select count(*) from notification_log where user_id = u1 and ref_id = sig_id and kind = 'new_signal') = 1,
    'a person who does not watch the asset must still be notified for their markets';
  insert into watchlist_items (user_id, asset_id) values (u1, a_id);
  -- 5. A watched asset cannot override deselected markets (independent of daily cap).
  delete from notification_log where user_id = u1;
  delete from user_markets where user_id = u1 and asset_class = 'crypto';
  insert into signal_events (signal_id, kind, price) values (sig_id, 'published', 100);
  insert into signal_events (signal_id, kind, price) values (sig_id, 'tp1_hit', 103);
  assert (select count(*) from notification_log where user_id = u1) = 0,
    'deselected crypto must not queue watched-asset pushes';
end $$;
