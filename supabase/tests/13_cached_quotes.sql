-- test: a newly ingested asset gets a quote and later candles update it without duplicates
do $$
declare
  a uuid;
  observed timestamptz := date_trunc('hour', now());
begin
  insert into assets (symbol, name, asset_class)
    values ('QUOTE-' || gen_random_uuid()::text, 'Quote regression', 'crypto') returning id into a;
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, source, is_final, fetched_at)
    values (a, '1h', observed - interval '24 hours', 100, 101, 99, 100, 'test', true, observed),
           (a, '1h', observed, 100, 111, 99, 110, 'test', false, observed);
  perform refresh_asset_quote(a);
  assert (select price = 110 and change_24h_pct = 10 and fetched_at = observed and not is_sample
    from latest_prices where asset_id = a), 'missing quote must be inserted from real observations';
  update candles set close = 105 where asset_id = a and open_time = observed;
  perform refresh_asset_quote(a);
  assert (select count(*) from latest_prices where asset_id = a) = 1, 'quote refresh must be idempotent';
  assert (select price = 105 and change_24h_pct = 5 from latest_prices where asset_id = a),
    'existing quote must update with latest candle';
end $$;
