-- test: the live check marks a signal entered only when price trades at the entry, not when it is merely near it on the favourable side
do $$
declare a uuid; b uuid; s_buy uuid; s_sell uuid; s_near uuid;
begin
  select id into a from assets where asset_class = 'crypto' and quote_provider is not null limit 1;
  select id into b from assets where asset_class = 'crypto' and id <> a limit 1;
  update assets set quote_provider = coalesce(quote_provider, 'binance') where id in (a, b);
  insert into latest_prices (asset_id, price, is_sample, fetched_at, observed_at, observation_source) values (a, 99.9, false, now(), now(), 'fixture')
    on conflict (asset_id) do update set price = 99.9, is_sample = false, fetched_at = now(), observed_at = now(), observation_source = 'fixture';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '1 minute') returning id into s_buy;
  perform check_live_entries();
  assert (select entry_reached_at from signals where id = s_buy) is not null, 'a buy is entered once price is at or below the entry';
  update signals set status = 'cancelled' where id = s_buy;
  update latest_prices set price = 100.2, fetched_at = now() where asset_id = a;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now() - interval '1 minute') returning id into s_near;
  perform check_live_entries();
  assert (select entry_reached_at from signals where id = s_near) is null, 'price above a buy entry, though inside the old zone, is not an entry';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at)
  values (a, 'sell', '1h', 100.5, 103, 97, 94, 91, 'active', false, now() - interval '1 minute') returning id into s_sell;
  perform check_live_entries();
  assert (select entry_reached_at from signals where id = s_sell) is null, 'price below a sell entry is not an entry';
  update latest_prices set price = 100.5, fetched_at = now() where asset_id = a;
  perform check_live_entries();
  assert (select entry_reached_at from signals where id = s_sell) is not null, 'a sell is entered when price reaches the entry';
end $$;
