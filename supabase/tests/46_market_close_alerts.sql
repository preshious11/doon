-- test: market close notices go to people following that market, once, for stocks daily and forex weekly, and never for crypto
do $$
declare u uuid := gen_random_uuid(); v uuid := gen_random_uuid(); n int; h text; b text;
begin
  insert into auth.users (id, email) values (u, 'close-a@example.test'), (v, 'close-b@example.test');
  insert into profiles (id) values (u), (v) on conflict do nothing;
  insert into user_markets (user_id, asset_class) values (u, 'stock'), (v, 'crypto');
  insert into notification_settings (user_id) values (u), (v) on conflict do nothing;

  assert announce_market_closes('2026-12-02 18:00:00+00') = 0, 'nothing while the market is open';
  assert announce_market_closes('2026-12-02 21:03:00+00') >= 1, 'stocks close on a Wednesday';
  select headline, body into h, b from market_alerts where kind = 'market_close' and dedupe_key = 'market_close:stock:2026-12-02';
  assert h = 'US stock markets closed for the day.', 'daily wording: ' || coalesce(h, 'null');
  assert b like '%Thursday at 09:30 New York time.', 'reopening is named: ' || coalesce(b, 'null');
  assert announce_market_closes('2026-12-02 21:08:00+00') = 0, 'not announced twice';
  assert (select count(*) from notification_log where user_id = u and kind = 'market_alert' and status = 'pending') = 1, 'the stock follower is told';
  assert (select count(*) from notification_log where user_id = v) = 0, 'the crypto follower is not told';

  perform announce_market_closes('2026-12-04 21:03:00+00');
  select headline, body into h, b from market_alerts where dedupe_key = 'market_close:stock:2026-12-04';
  assert h = 'US stock markets closed for the week.', 'Friday is the week: ' || coalesce(h, 'null');
  assert b like '%Monday at 09:30 New York time.', 'Monday reopening: ' || coalesce(b, 'null');

  perform announce_market_closes('2026-12-04 22:03:00+00');
  assert exists (select 1 from market_alerts where dedupe_key = 'market_close:forex:2026-12-04' and headline = 'Forex and commodity markets closed for the week.'), 'forex closes for the week';
  assert not exists (select 1 from market_alerts where kind = 'market_close' and asset_class = 'crypto'), 'crypto never closes';
end $$;
