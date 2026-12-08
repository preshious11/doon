-- test: an open signal published before its market's last close is closed at that close; crypto and newer signals are left alone
do $$
declare f uuid; k uuid; lc timestamptz; k_kind text; s_old uuid; s_new uuid; s_cry uuid; s_idle uuid; r record;
begin
  select id, kind into f, k_kind from assets where asset_class = 'forex' and is_active limit 1;
  select id into k from assets where symbol = 'DOGE/USDT';
  lc := last_market_close('forex', k_kind, now());
  assert lc is not null and lc <= now(), 'forex has a last close';
  delete from candles where asset_id in (f, k) and timeframe = '1h';
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final) values
    (f, '1h', lc - interval '2 hours', 1.10, 1.12, 1.09, 1.11, 1, 'test', true),
    (f, '1h', lc - interval '1 hour', 1.11, 1.13, 1.10, 1.12, 1, 'test', true);
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at)
  values (f, 'buy', '1d', 1.10, 1.08, 1.12, 1.14, 1.16, 'active', false, lc - interval '3 hours', lc - interval '2 hours') returning id into s_old;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at)
  values (f, 'sell', '1h', 1.10, 1.12, 1.08, 1.06, 1.04, 'active', false, lc + interval '1 minute', lc + interval '2 minutes') returning id into s_new;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, entry_reached_at)
  values (k, 'buy', '1h', 100, 97, 103, 'active', false, lc - interval '3 hours', lc - interval '2 hours') returning id into s_cry;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (f, 'buy', '1h', 1.10, 1.08, 1.12, 1.14, 1.16, 'active', false, lc - interval '4 hours') returning id into s_idle;

  assert close_signals_at_market_close() >= 2, 'two signals closed';
  select * into r from signals where id = s_old;
  assert r.status = 'expired' and r.closed_at = lc, 'the entered signal expired at the close: ' || r.status || ' ' || coalesce(r.closed_at::text, 'null');
  assert (select price from signal_events where signal_id = s_old and kind = 'expired') = 1.12, 'at the last price of the session';
  assert (select status from signals where id = s_idle) = 'cancelled', 'a signal that never entered is cancelled, not counted';
  assert (select status from signals where id = s_new) = 'active', 'a signal published after the close is left alone';
  assert (select status from signals where id = s_cry) = 'active', 'crypto is left alone';
  assert close_signals_at_market_close() = 0, 'nothing more to close';
end $$;
