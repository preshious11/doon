-- test: an open signal published before its market's last close is closed at that close; crypto and newer signals are left alone
do $$
declare f uuid; f_idle uuid; f_new uuid; k uuid; lc timestamptz; k_kind text; s_old uuid; s_new uuid; s_cry uuid; s_idle uuid; r record;
begin
  select id, kind into f, k_kind from assets where symbol = 'EUR/USD';
  select id into f_idle from assets where symbol = 'GBP/USD';
  select id into f_new from assets where symbol = 'USD/JPY';
  select id into k from assets where symbol = 'DOGE/USDT';
  lc := last_market_close('forex', k_kind, now());
  assert lc is not null and lc <= now(), 'forex has a last close';
  delete from candles where asset_id in (f, f_idle, f_new, k) and timeframe = '1h';
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final) values
    (f, '1h', lc - interval '2 hours', 1.10, 1.12, 1.09, 1.11, 1, 'test', true),
    (f, '1h', lc - interval '1 hour', 1.11, 1.13, 1.10, 1.12, 1, 'test', true),
    (f_idle, '1h', lc - interval '2 hours', 1.10, 1.12, 1.09, 1.11, 1, 'test', true),
    (f_idle, '1h', lc - interval '1 hour', 1.11, 1.13, 1.10, 1.12, 1, 'test', true);
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at)
  values (f, 'buy', '1h', 1.10, 1.08, 1.17, 1.19, 1.21, 'active', false, lc - interval '2 hours', lc - interval '2 hours') returning id into s_old;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at)
  values (f_new, 'sell', '1h', 1.10, 1.12, 1.08, 1.06, 1.04, 'active', false, lc + interval '1 minute', lc + interval '2 minutes') returning id into s_new;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, entry_reached_at)
  values (k, 'buy', '1h', 100, 97, 103, 'active', false, lc - interval '3 hours', lc - interval '2 hours') returning id into s_cry;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (f_idle, 'buy', '1h', 1.06, 1.05, 1.08, 1.10, 1.12, 'active', false, lc - interval '2 hours') returning id into s_idle;

  assert close_signals_at_market_close() = 0, 'unverified prices cannot close a signal';
  assert (select market_data_pending_reason is not null from signals where id = s_old);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id in (f, f_idle) and source = 'test';
  assert close_signals_at_market_close() >= 2, 'two signals closed once the final interval is validated';
  select * into r from signals where id = s_old;
  assert r.status = 'expired' and r.closed_at = lc, 'the entered signal expired at the close: ' || r.status || ' ' || coalesce(r.closed_at::text, 'null');
  assert (select price from signal_events where signal_id = s_old and kind = 'expired') = 1.12, 'at the last price of the session';
  assert (select status from signals where id = s_idle) = 'cancelled', 'a signal that never entered is cancelled, not counted';
  assert (select status from signals where id = s_new) = 'active', 'a signal published after the close is left alone';
  assert (select status from signals where id = s_cry) = 'active', 'crypto is left alone';
  assert close_signals_at_market_close() = 0, 'nothing more to close';
end $$;

-- test: a legacy daily signal and a four-hour signal without coverage to session close stay active
do $$
declare a uuid; b uuid; cutoff timestamptz; old_daily uuid; partial uuid;
begin
  select id into a from assets where symbol = 'EUR/USD';
  select id into b from assets where symbol = 'GBP/USD';
  cutoff := last_market_close('forex', 'spot', now());
  -- Use the most recent winter Friday close at 22:00 UTC. It falls inside a UTC 4h bucket.
  if extract(hour from cutoff at time zone 'UTC') <> 22 then
    cutoff := timestamptz '2026-11-27 22:00Z';
  end if;
  insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,entry_reached_at)
  values(a,'buy','1d',100,97,103,106,109,'active',false,cutoff - interval '1 day',cutoff - interval '18 hours')
  returning id into old_daily;
  insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,entry_reached_at)
  values(b,'buy','4h',100,97,103,106,109,'active',false,cutoff - interval '6 hours',cutoff - interval '5 hours')
  returning id into partial;
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values (a,'1h',cutoff - interval '1 hour',100,101,99,100,'fixture',true,cutoff),
         (b,'1h',cutoff - interval '1 hour',100,101,99,100,'fixture',true,cutoff),
         (b,'4h',cutoff - interval '6 hours',100,101,99,100,'fixture',true,cutoff - interval '2 hours');
  perform close_signals_at_market_close();
  assert (select status = 'active' and market_data_pending_reason is not null from signals where id = old_daily);
  assert (select status = 'active' and market_data_pending_reason = 'Outcome evidence does not cover settlement cutoff'
    from signals where id = partial);
  assert not exists (select 1 from signal_events where signal_id in (old_daily, partial));
end $$;
