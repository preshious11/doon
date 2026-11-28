-- test: the rule collector reads every provider that stores candles, including Gate
do $$
declare src text; gate_assets int; n int;
begin
  select prosrc into src from pg_proc where proname = 'collect_candidates' and pronamespace = 'public'::regnamespace;
  assert src like '%''binance''%' and src like '%''twelvedata''%' and src like '%''gate''%', 'collect_candidates must list binance, twelvedata and gate';
  select count(*) into gate_assets from assets where quote_provider = 'gate' and is_active;
  assert gate_assets > 0, 'there must be Gate assets for this to matter';
  -- Run it against one Gate asset that has a final candle in every timeframe, and check it records that it looked.
  insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
  select a.id, tf, date_trunc('hour', now()) - interval '2 hours', 1, 1, 1, 1, 1, 'test', true
  from assets a, unnest(array['1h', '4h', '1d']::timeframe[]) tf where a.quote_provider = 'gate' and a.is_active
  on conflict do nothing;
  update assets set is_stale = false where quote_provider = 'gate';
  perform collect_candidates();
  select count(*) into n from rule_runs r join assets a on a.id = r.asset_id where a.quote_provider = 'gate';
  assert n > 0, 'the collector must have looked at the Gate assets';
end $$;
