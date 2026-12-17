-- test: market hours: stocks open on a weekday session, closed after hours and at weekends
do $$ begin
  assert market_open_at('stock', 'spot', '2026-11-25 15:00:00+00'), 'Wed 10:00 New York should be open';
  assert not market_open_at('stock', 'spot', '2026-11-25 22:00:00+00'), 'Wed 17:00 New York should be closed';
  assert not market_open_at('stock', 'spot', '2026-11-28 16:00:00+00'), 'Saturday should be closed';
  assert market_open_at('index', 'proxy', '2026-11-25 15:00:00+00'), 'an ETF proxy follows stock hours';
  assert not market_open_at('index', 'proxy', '2026-11-25 23:00:00+00'), 'an ETF proxy is closed after hours';
end $$;

-- test: market hours: US holidays close stocks, but not forex or crypto
do $$ begin
  assert not market_open_at('stock', 'spot', '2026-11-26 15:00:00+00'), 'Thanksgiving is a holiday';
  assert not market_open_at('index', 'proxy', '2026-12-25 15:00:00+00'), 'Christmas is a holiday for proxies';
  assert market_open_at('forex', 'spot', '2026-11-26 15:00:00+00'), 'forex trades on Thanksgiving';
  assert market_open_at('crypto', 'spot', '2026-12-25 15:00:00+00'), 'crypto never closes';
end $$;

-- test: market hours: forex runs Sunday 17:00 to Friday 17:00 New York time
do $$ begin
  assert not market_open_at('forex', 'spot', '2026-11-28 12:00:00+00'), 'Saturday closed';
  assert not market_open_at('forex', 'spot', '2026-11-29 20:00:00+00'), 'Sunday 15:00 New York closed';
  assert market_open_at('forex', 'spot', '2026-11-29 23:00:00+00'), 'Sunday 18:00 New York open';
  assert not market_open_at('forex', 'spot', '2026-11-27 23:00:00+00'), 'Friday 18:00 New York closed';
end $$;

-- test: candle upsert is idempotent and a final candle is never overwritten by a forming one
do $$
declare a uuid; n int; before_close numeric;
begin
  select id into a from assets where symbol = 'BTC/USDT';
  perform upsert_candles(a, '1h', 'test', '[{"t":"2020-01-01T00:00:00Z","o":"10","h":"12","l":"9","c":"11","v":"5"}]');
  perform upsert_candles(a, '1h', 'test', '[{"t":"2020-01-01T00:00:00Z","o":"10","h":"12","l":"9","c":"11","v":"5"}]');
  select count(*) into n from candles where asset_id = a and open_time = '2020-01-01T00:00:00Z';
  assert n = 1, 'same candle sent twice must stay one row, got ' || n;
  assert (select is_final from candles where asset_id = a and open_time = '2020-01-01T00:00:00Z'), 'an old candle is final';
  perform upsert_candles(a, '1h', 'test', '[{"t":"2020-01-01T00:00:00Z","o":"10","h":"13","l":"9","c":"13","v":"6"}]');
  select close into before_close from candles where asset_id = a and open_time = '2020-01-01T00:00:00Z';
  assert before_close = 11, 'a final candle must not change, close is ' || before_close;
end $$;

-- test: candle upsert refreshes the forming candle and rejects malformed rows
do $$
declare a uuid; t text; c numeric;
begin
  select id into a from assets where symbol = 'BTC/USDT';
  t := to_char(date_trunc('hour', now()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', t, 'o', '10', 'h', '12', 'l', '9', 'c', '11', 'v', '1')));
  assert not (select is_final from candles where asset_id = a and timeframe = '1h' and open_time = date_trunc('hour', now())), 'the current hour is not final';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', t, 'o', '10', 'h', '14', 'l', '9', 'c', '13', 'v', '2')));
  select close into c from candles where asset_id = a and timeframe = '1h' and open_time = date_trunc('hour', now());
  assert c = 13, 'a forming candle updates, close is ' || c;
  assert upsert_candles(a, '15m', 'test', '[{"t":"2020-01-02T00:00:00Z","o":"10","h":"5","l":"9","c":"11"}]') = 0, 'high below low is rejected';
end $$;

-- test: parsers read each provider's format
do $$
declare r jsonb;
begin
  r := parse_binance('[[1795608000000,"58640.34","58784.01","58474.20","58749.22","697.4",1795611599999,"0",1,"0","0","0"]]');
  assert jsonb_array_length(r) = 1 and (r -> 0 ->> 'c')::numeric = 58749.22, 'binance close';
  r := parse_bybit('{"result":{"list":[["1795615200000","58080.9","58344.8","58001","58315.4","195.3"],["1795611600000","1","2","1","2","3"]]}}');
  assert (r -> 0 ->> 't') < (r -> 1 ->> 't'), 'bybit comes newest first and is sorted oldest first';
  r := parse_twelvedata('{"values":[{"datetime":"2026-11-25 14:30:00","open":"1.1","high":"1.2","low":"1.0","close":"1.15","volume":"10"},{"datetime":"2026-11-25","open":"2","high":"3","low":"1","close":"2"}]}');
  assert (r -> 0 ->> 't') = '2026-11-25T00:00:00Z', 'a date-only daily bar becomes midnight UTC';
  assert (r -> 1 ->> 't') = '2026-11-25T14:30:00Z', 'intraday time kept as UTC';
end $$;

-- test: four-hour candles are built from hourly ones
do $$
declare a uuid; c record; d timestamptz := date_trunc('week', now()) - interval '5 days'; -- always a Wednesday: forex is closed at weekends
begin
  select id into a from assets where symbol = 'EUR/USD';
  delete from candles where asset_id = a;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char(d at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', '1', 'h', '2', 'l', '0.5', 'c', '1.5'),
    jsonb_build_object('t', to_char((d + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', '1.5', 'h', '3', 'l', '1', 'c', '2'),
    jsonb_build_object('t', to_char((d + interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', '2', 'h', '2.5', 'l', '0.4', 'c', '1'),
    jsonb_build_object('t', to_char((d + interval '3 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', '1', 'h', '1.8', 'l', '0.9', 'c', '1.2')));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform build_derived_4h(a);
  select * into c from candles where asset_id = a and timeframe = '4h' and open_time = d;
  assert c.open = 1 and c.high = 3 and c.low = 0.4 and c.close = 1.2, 'aggregate wrong';
end $$;

-- test: market hours: NYSE 2026 Thanksgiving/Christmas holidays and 13:00 NY early closes
do $$ begin
  -- Thu 26 Nov 2026 (Thanksgiving): closed all day (EST = UTC-5, so 15:00 UTC = 10:00 NY)
  assert not market_open_at('stock', 'spot', '2026-11-26 15:00:00+00'), 'Nov 26 2026 closed';
  -- Fri 27 Nov 2026 (Day after Thanksgiving): open at 12:30 NY (17:30 UTC), closed at 13:00 NY (18:00 UTC)
  assert market_open_at('stock', 'spot', '2026-11-27 17:30:00+00'), 'Nov 27 2026 12:30 NY open';
  assert not market_open_at('stock', 'spot', '2026-11-27 18:00:00+00'), 'Nov 27 2026 13:00 NY early close';
  assert not market_open_at('index', 'proxy', '2026-11-27 18:30:00+00'), 'Nov 27 2026 proxy early close';
  -- Thu 24 Dec 2026 (Christmas Eve): open at 12:59 NY (17:59 UTC), closed at 13:00 NY (18:00 UTC)
  assert market_open_at('stock', 'spot', '2026-12-24 17:59:00+00'), 'Dec 24 2026 12:59 NY open';
  assert not market_open_at('stock', 'spot', '2026-12-24 18:00:00+00'), 'Dec 24 2026 13:00 NY early close';
  -- Fri 25 Dec 2026 (Christmas Day): closed all day
  assert not market_open_at('stock', 'spot', '2026-12-25 15:00:00+00'), 'Dec 25 2026 closed';
end $$;
