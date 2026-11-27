-- test: Gate OHLC and base volume are parsed in the documented field order
do $$
declare parsed jsonb;
begin
  parsed := parse_gate('[["1700000000","999.00","12.5","13","11","12","80","true"]]'::jsonb);
  assert (parsed -> 0 ->> 'o')::numeric = 12;
  assert (parsed -> 0 ->> 'h')::numeric = 13;
  assert (parsed -> 0 ->> 'l')::numeric = 11;
  assert (parsed -> 0 ->> 'c')::numeric = 12.5;
  assert (parsed -> 0 ->> 'v')::numeric = 80, 'use base volume, not quote volume';
  parsed := parse_gate('[["1700000000","999.00","12.5","13","11","12"]]'::jsonb);
  assert parsed -> 0 ->> 'v' is null, 'legacy quote volume must not become base volume';
end $$;

-- test: Gate candle responses populate a new asset and its cached quote
do $$
declare a uuid; fake bigint := 990000014; stamp bigint;
begin
  insert into assets (symbol, name, asset_class, quote_provider, quote_symbol)
  values ('GATE-' || gen_random_uuid()::text, 'Gate regression', 'crypto', 'gate', 'KAS_USDT') returning id into a;
  stamp := extract(epoch from date_trunc('hour', now()) - interval '2 hours')::bigint;
  insert into net._http_response (id, status_code, content, created)
  values (fake, 200, jsonb_build_array(
    jsonb_build_array(stamp::text, '999', '12.5', '13', '11', '12', '80', 'true')
  )::text, now());
  insert into ingest_requests (request_id, provider, timeframe, targets)
  values (fake, 'gate', '1h', jsonb_build_array(jsonb_build_object('asset_id', a, 'symbol', 'KAS_USDT')));
  perform ingest_candles();
  assert exists(select 1 from candles where asset_id = a and source = 'gate' and is_final and close = 12.5),
    'real Gate response must reach the candle store';
  assert exists(select 1 from latest_prices where asset_id = a and price = 12.5),
    'new Gate asset must get a cached quote';
end $$;

-- test: a corrected Gate mapping ignores recent failed Binance requests
update assets set is_active = false;
do $$
declare a uuid; fake bigint := 990000015;
begin
  insert into assets (symbol, name, asset_class, quote_provider, quote_symbol)
  values ('GATE-' || gen_random_uuid()::text, 'Gate scheduler regression', 'crypto', 'gate', 'KAS_USDT') returning id into a;
  update provider_limits set paused_until = null where provider = 'gate';
  delete from provider_calls where provider = 'gate';
  insert into ingest_requests (request_id, provider, timeframe, targets, done)
  values (fake, 'binance', '1h', jsonb_build_array(jsonb_build_object('asset_id', a)), true);
  perform ingest_candles();
  assert exists(select 1 from ingest_requests where provider = 'gate' and timeframe = '1h'
    and targets @> jsonb_build_array(jsonb_build_object('asset_id', a))),
    'failed old-provider requests must not delay the corrected provider';
end $$;
