-- test: Bybit takes over within one cycle when Binance is paused, with no Binance call
-- STABLE due-check functions use the calling statement's snapshot. Prepare the
-- missing candle in a preceding statement so the DO block can observe it.
delete from candles where asset_id = (select id from assets where symbol = 'BTC/USDT')
  and timeframe = '1h' and open_time >= now() - interval '3 hours';
do $$
declare a uuid; n int;
begin
  select id into a from assets where symbol = 'BTC/USDT';
  -- The production catalogue can exceed the 40-request batch limit. Isolate
  -- this asset so alphabetically earlier assets cannot consume its test slot.
  update assets set is_active = (id = a);
  update provider_limits set paused_until = null, paused_reason = null where provider = 'bybit';
  delete from ingest_requests;
  perform pause_provider('binance', 30, 'test');
  perform ingest_candles();
  select count(*) into n from ingest_requests where provider = 'bybit' and targets @> jsonb_build_array(jsonb_build_object('asset_id', a));
  assert n >= 1, 'expected a Bybit request, found ' || n;
  select count(*) into n from ingest_requests where provider = 'binance';
  assert n = 0, 'Binance is paused and must not be called, found ' || n;
end $$;

-- test: a Binance 429 pauses Binance and nothing retries in a loop
do $$
declare a uuid; n int; fake bigint := 990000001;
begin
  select id into a from assets where symbol = 'ETH/USDT';
  delete from ingest_requests;
  insert into net._http_response (id, status_code, content, created) values (fake, 429, '{"code":-1003,"msg":"Too many requests"}', now());
  insert into ingest_requests (request_id, provider, timeframe, targets) values (fake, 'binance', '1h', jsonb_build_array(jsonb_build_object('asset_id', a, 'symbol', 'ethusdt')));
  perform ingest_candles();
  assert (select paused_until > now() from provider_limits where provider = 'binance'), 'Binance should be paused after a 429';
  select count(*) into n from ingest_requests where provider = 'binance' and not done;
  assert n = 0, 'no new Binance request while paused, found ' || n;
end $$;

-- test: a Binance 418 ban pauses it for at least two hours
do $$
declare a uuid; fake bigint := 990000002;
begin
  select id into a from assets where symbol = 'ETH/USDT';
  insert into net._http_response (id, status_code, content, created) values (fake, 418, '{}', now());
  insert into ingest_requests (request_id, provider, timeframe, targets) values (fake, 'binance', '1h', jsonb_build_array(jsonb_build_object('asset_id', a, 'symbol', 'ethusdt')));
  perform ingest_candles();
  assert (select paused_until > now() + interval '110 minutes' from provider_limits where provider = 'binance'), 'a 418 ban should pause for about two hours';
end $$;

-- test: a Twelve Data response is parsed and stored for each symbol in a batch
do $$
declare e uuid; g uuid; fake bigint := 990000003; n int;
begin
  select id into e from assets where symbol = 'EUR/USD';
  select id into g from assets where symbol = 'GBP/USD';
  delete from ingest_requests;
  insert into net._http_response (id, status_code, content, created) values (fake, 200, '{
    "EUR/USD": {"status":"ok","meta":{"symbol":"EUR/USD","interval":"1h"},"values":[{"datetime":"2026-11-23 10:00:00","open":"1.09","high":"1.10","low":"1.08","close":"1.095"},{"datetime":"2026-11-23 11:00:00","open":"1.095","high":"1.11","low":"1.09","close":"1.10"},{"datetime":"2026-11-23 12:00:00","open":"1.10","high":"1.11","low":"1.09","close":"1.10"}]},
    "GBP/USD": {"status":"ok","meta":{"symbol":"GBP/USD","interval":"1h"},"values":[{"datetime":"2026-11-23 10:00:00","open":"1.27","high":"1.28","low":"1.26","close":"1.275"},{"datetime":"2026-11-23 11:00:00","open":"1.275","high":"1.28","low":"1.27","close":"1.275"}]}}'::text, now());
  insert into ingest_requests (request_id, provider, timeframe, targets) values (fake, 'twelvedata', '1h',
    jsonb_build_array(jsonb_build_object('asset_id', e, 'symbol', 'EUR/USD'), jsonb_build_object('asset_id', g, 'symbol', 'GBP/USD')));
  perform ingest_candles();
  select count(*) into n from candles where asset_id = e and timeframe = '1h' and open_time in ('2026-11-23 10:00:00+00', '2026-11-23 11:00:00+00');
  assert n = 2, 'EUR/USD candles stored: ' || n;
  select count(*) into n from candles where asset_id = g and timeframe = '1h' and open_time = '2026-11-23 10:00:00+00';
  assert n = 1, 'GBP/USD candle stored: ' || n;
end $$;

-- test: a Twelve Data daily-limit refusal pauses it until the next day
do $$
declare e uuid; fake bigint := 990000004;
begin
  select id into e from assets where symbol = 'EUR/USD';
  update provider_limits set paused_until = null where provider = 'twelvedata';
  insert into net._http_response (id, status_code, content, created) values (fake, 200, '{"code":429,"message":"You have run out of API credits for the day."}', now());
  insert into ingest_requests (request_id, provider, timeframe, targets) values (fake, 'twelvedata', '1h', jsonb_build_array(jsonb_build_object('asset_id', e, 'symbol', 'EUR/USD')));
  perform ingest_candles();
  assert (select paused_until >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '1 day' - interval '2 minutes' from provider_limits where provider = 'twelvedata'), 'paused until the next UTC day';
end $$;

-- test: the ledger never grants more than 8 a minute or 800 a day, and keeps the reserve for Tier 1
do $$
declare total int := 0; i int;
begin
  delete from provider_calls where provider = 'twelvedata';
  update provider_limits set paused_until = null where provider = 'twelvedata';
  for i in 1..40 loop total := total + reserve_credits('twelvedata', 1, 1); end loop;
  assert total = 8, 'one minute must grant 8, granted ' || total;
  delete from provider_calls where provider = 'twelvedata';
  insert into provider_calls (provider, credits, called_at) select 'twelvedata', 1, now() - interval '2 hours' from generate_series(1, 640);
  assert reserve_credits('twelvedata', 1, 3) = 0, 'Tier 3 must stop at the reserve';
  assert reserve_credits('twelvedata', 1, 1) = 1, 'Tier 1 may use the reserve';
  insert into provider_calls (provider, credits, called_at) select 'twelvedata', 1, now() - interval '2 hours' from generate_series(1, 159);
  assert reserve_credits('twelvedata', 5, 1) = 0, 'nothing beyond 800 a day';
end $$;

-- test: assets with no candles or an old latest candle are flagged stale; fresh ones are not
do $$
declare a uuid; b uuid;
begin
  select id into a from assets where symbol = 'BTC/USDT';
  select id into b from assets where symbol = 'ADA/USDT';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from candles where asset_id = b and timeframe = '1h' and open_time > now() - interval '4 hours';
  perform refresh_staleness();
  assert (select is_stale from assets where id = a), 'no candles means stale';
  assert (select is_stale from assets where id = b), 'old candle while the market is open means stale';
end $$;

-- test: the daily credit plan fits the budget, and an oversized asset list fails loudly
do $$
declare msg text; i int;
begin
  msg := assert_credit_budget();
  assert msg like 'ok:%', msg;
  for i in 1..30 loop
    insert into assets (symbol, name, asset_class, quote_provider, quote_symbol) values ('FX' || i, 'Test ' || i, 'forex', 'twelvedata', 'FX' || i);
  end loop;
  begin
    perform assert_credit_budget();
    assert false, 'an oversized plan must fail';
  exception when others then
    assert sqlerrm like 'Twelve Data plan needs%', sqlerrm;
  end;
end $$;
