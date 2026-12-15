-- test: a newly ingested asset gets a quote and later candles update it without duplicates
do $$
declare
  a uuid;
  observed timestamptz := date_trunc('hour', now()) - interval '1 hour';
begin
  insert into assets (symbol, name, asset_class)
    values ('QUOTE-' || gen_random_uuid()::text, 'Quote regression', 'crypto') returning id into a;
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, source, is_final, fetched_at)
    values (a, '1h', observed - interval '25 hours', 100, 101, 99, 100, 'test', true, observed),
           (a, '1h', observed - interval '1 hour', 100, 111, 99, 110, 'test', true, observed);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = fetched_at
    where asset_id = a and timeframe = '1h' and is_final;
  perform refresh_asset_quote(a);
  assert (select price = 110 and change_24h_pct = 10 and observed_at = observed and not is_sample
    from latest_prices where asset_id = a), 'missing quote must be inserted from real observations';
  insert into candles (asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at,response_arrived_at)
  values (a,'1h',observed,110,111,99,105,'test',true,observed + interval '1 hour',now());
  perform refresh_asset_quote(a);
  assert (select count(*) from latest_prices where asset_id = a) = 1, 'quote refresh must be idempotent';
  assert (select price = 105 and change_24h_pct = 5 from latest_prices where asset_id = a),
    'existing quote must update with latest candle';
end $$;
