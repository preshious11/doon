-- test: the quiet-market summary counts checks and groups every turned-down setup into a plain category, with no internal names
do $$
declare u uuid := gen_random_uuid(); a uuid; before_s jsonb; after_s jsonb; cat jsonb; t0 timestamptz := date_trunc('hour', now()) - interval '3 hours';
  function_text text;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'quiet@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into user_markets (user_id, asset_class) values (u, 'crypto') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  before_s := quiet_market_summary();
  reset role;

  perform upsert_candles(a, '15m', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char(t0 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 102, 'l', 99.5, 'c', 101)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, timeframe, rule, status, rejection_reason) values
    (a, 'buy', 100, 95, 105, '1h', 'ema_cross', 'rejected', 'this asset already has an open signal'),
    (a, 'buy', 100, 95, 105, '1h', 'ema_cross', 'rejected', 'an active signal already exists on this asset and timeframe'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'asset is in its cooldown period after its last signal'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'daily limit of new crypto signals reached (12)'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'candidate is too old: its candle closed more than 3 bars ago'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'market is closed'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'reward to risk at TP1 is 0.8, below the minimum 1.5'),
    (a, 'buy', 100, 95, 105, '1h', 'breakout', 'accepted', null);

  set local role authenticated;
  after_s := quiet_market_summary();
  reset role;

  assert (after_s->>'setups_found')::int - (before_s->>'setups_found')::int = 8, 'eight setups found';
  assert (after_s->>'turned_down')::int - (before_s->>'turned_down')::int = 7, 'seven turned down';
  assert (after_s->>'assets_checked')::int >= 1 and (after_s->>'timeframes_checked')::int >= 1, 'assets and timeframes checked are counted';
  for cat in select * from jsonb_array_elements(after_s->'reasons') loop
    assert cat->>'category' in ('too_close', 'recent', 'limit', 'late', 'closed', 'quality'), 'only plain category ids: ' || (cat->>'category');
  end loop;
  assert coalesce((select (e->>'count')::int from jsonb_array_elements(after_s->'reasons') e where e->>'category' = 'too_close'), 0)
       - coalesce((select (e->>'count')::int from jsonb_array_elements(before_s->'reasons') e where e->>'category' = 'too_close'), 0) = 2, 'two were too close to another idea';
  assert coalesce((select (e->>'count')::int from jsonb_array_elements(after_s->'reasons') e where e->>'category' = 'quality'), 0)
       - coalesce((select (e->>'count')::int from jsonb_array_elements(before_s->'reasons') e where e->>'category' = 'quality'), 0) = 1, 'one did not pass quality checks';
  function_text := after_s::text;
  assert function_text !~* 'ema_cross|breakout|cooldown|candidate|reward to risk', 'no internal names or raw reasons leave the database';
  assert (after_s->>'next_check_at')::timestamptz > now() and extract(minute from (after_s->>'next_check_at')::timestamptz)::int % 5 = 0, 'the next check is the next five-minute mark';
end $$;

-- test: only the person's own markets count, and signed-out users cannot call it
do $$
declare u uuid := gen_random_uuid(); a uuid; s jsonb;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'quiet2@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  delete from user_markets where user_id = u;
  insert into user_markets (user_id, asset_class) values (u, 'forex');
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, timeframe, rule, status, rejection_reason)
  values (a, 'buy', 100, 95, 105, '1h', 'breakout', 'rejected', 'market is closed');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  s := quiet_market_summary();
  reset role;
  assert not exists (select 1 from jsonb_array_elements(s->'reasons') e where e->>'category' = 'closed' and (e->>'count')::int > (select count(*) from signal_candidates sc join assets x on x.id = sc.asset_id where x.asset_class = 'forex' and sc.rejection_reason = 'market is closed' and sc.created_at > now() - interval '24 hours')), 'a crypto setup is not counted for a forex-only person';
  assert not has_function_privilege('anon', 'quiet_market_summary()', 'EXECUTE'), 'signed-out users cannot call it';
  assert has_function_privilege('authenticated', 'quiet_market_summary()', 'EXECUTE'), 'signed-in users can';
end $$;
