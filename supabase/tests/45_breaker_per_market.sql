-- test: a stale stock market does not trip the breaker; other triggers still do
do $$
declare r text;
begin
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
  delete from candles where timeframe = '1h' and asset_id in (select id from assets where asset_class = 'stock');
  r := circuit_check();
  assert coalesce(r, '') not like '%candle%', 'stale candles never trip the breaker';
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'false', 'breaker stays off';
  perform trip_circuit_breaker('test');
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'true', 'manual trip still works';
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
end $$;
