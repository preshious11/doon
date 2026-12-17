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
  update candles set validated_close_at = open_time + case timeframe when '1d' then interval '24 hours' else interval '1 hour' end,
    response_arrived_at = now() where asset_id in (select id from assets where quote_provider = 'gate') and timeframe = '1h' and source = 'test' and is_final;

  perform collect_candidates();
  select count(*) into n from rule_runs r join assets a on a.id = r.asset_id where a.quote_provider = 'gate';
  assert n > 0, 'the collector must have looked at the Gate assets';
end $$;

-- test: collect_candidates() reads every provider that can quote an asset, so none can be dropped without a failing test
do $$
declare src text; rule text; p text; missing text[] := '{}';
begin
  select prosrc into src from pg_proc where proname = 'collect_candidates' and pronamespace = 'public'::regnamespace;
  select pg_get_constraintdef(oid) into rule from pg_constraint where conname = 'assets_quote_provider_check';
  assert rule is not null, 'the quote provider rule must exist';
  for p in
    select quote_provider from assets where is_active and quote_provider is not null
    union
    select provider from provider_limits where position('''' || provider || '''' in rule) > 0
  loop
    if position('''' || p || '''' in src) = 0 then missing := missing || p; end if;
  end loop;
  assert cardinality(missing) = 0, 'collect_candidates() does not read these quote providers: ' || array_to_string(missing, ', ');
end $$;
