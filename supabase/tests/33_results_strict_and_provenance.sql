-- test: results_strict headline columns equal signal_stats for the full window, per period and market; the strict figures agree with results_summary for all-time
do $$
declare u uuid; bad int; n int;
begin
  u := gen_random_uuid(); insert into auth.users (id, email) values (u, 'strict-test@example.test') on conflict do nothing;
  insert into profiles (id, created_at) values (u, now() - interval '400 days') on conflict (id) do update set created_at = now() - interval '400 days';
  delete from user_markets where user_id = u;
  insert into user_markets (user_id, asset_class) select u, c from unnest(enum_range(null::asset_class)) c;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, result_r, highest_tp, rule)
  select a.id, 'buy', '1h', 100, 97, 103, 106, 109, v.st::signal_status, false, now() - interval '2 days' + v.i * interval '1 hour', now() - interval '2 days', now() - interval '1 day' + v.i * interval '1 hour', v.r, v.tp, 'ema_cross'
  from (select id from assets where asset_class = 'crypto' limit 1) a,
       (values (1, 'stopped', -1, 0), (2, 'stopped', 1, 1), (3, 'tp3_hit', 3, 3), (4, 'expired', 0, 0)) v(i, st, r, tp);
  select count(*) into n from results_strict where period = 'all' and win = 'full' and asset_class = 'all';
  assert n = 1, 'one row for all history, all markets';
  select count(*) into bad from results_strict r join signal_stats s on s.period = r.period and s.asset_class = r.asset_class and s.symbol = 'all'
   where r.win = 'full' and (r.closed_count, r.wins, r.losses, r.expired_count, r.net_r, r.avg_r) is distinct from (s.closed_count, s.wins, s.losses, s.expired_count, s.net_r, s.avg_r)
      or r.win = 'full' and r.win_rate is distinct from s.win_rate and r.period = s.period and r.asset_class = s.asset_class and s.symbol = 'all';
  assert bad = 0, 'the headline columns equal signal_stats';
  assert (select net_r_final_exit from results_strict where period = 'all' and win = 'full' and asset_class = 'all') = (select net_r_final_exit from results_summary where dimension = 'all'), 'strict net agrees with results_summary';
end $$;

-- test: a signal marked manual_backfill stays in the database but leaves every statistics view; the since-gates window starts at the gates setting
do $$
declare u uuid; sid uuid; before_n int; after_n int; a uuid;
begin
  u := gen_random_uuid(); insert into auth.users (id, email) values (u, 'strict-test@example.test') on conflict do nothing;
  insert into profiles (id, created_at) values (u, now() - interval '400 days') on conflict (id) do update set created_at = now() - interval '400 days';
  delete from user_markets where user_id = u;
  insert into user_markets (user_id, asset_class) values (u, 'crypto');
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, result_r, highest_tp, rule)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'stopped', false, now() - interval '3 days', now() - interval '3 days', now() - interval '2 days', -1, 0, 'breakout') returning id into sid;
  select coalesce(max(closed_count), 0) into before_n from results_strict where period = 'all' and win = 'full' and asset_class = 'all';
  update signals set provenance = 'manual_backfill' where id = sid;
  select coalesce(max(closed_count), 0) into after_n from results_strict where period = 'all' and win = 'full' and asset_class = 'all';
  assert after_n = before_n - 1, 'the marked signal leaves the statistics: before ' || coalesce(before_n::text, 'null') || ' after ' || after_n;
  assert (select count(*) from signals where id = sid) = 1, 'and stays in the database';
  update vetting_settings set value = to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') where key = 'gates_live_at';
  assert coalesce((select closed_count from results_strict where period = 'all' and win = 'since_gates' and asset_class = 'all'), 0) <= coalesce((select closed_count from results_strict where period = 'all' and win = 'full' and asset_class = 'all'), 0), 'since gates is a subset of the full history';
end $$;
