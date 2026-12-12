-- test: the live record counts finished, entered signals since the gates, leaves out marked and cancelled ones, and reports the target
do $$
declare a uuid; before_n int; r record;
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  insert into auth.users(id,raw_user_meta_data) values(auth.uid(),jsonb_build_object('terms_version',(select value from app_flags where key='terms_version')));
  select id into a from assets where asset_class = 'crypto' limit 1;
  select coalesce(max(closed_count), 0) into before_n from live_record;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, result_r, highest_tp, rule)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'stopped', false, now() - interval '1 day', now() - interval '1 day', now() - interval '20 hours', -1, 0, 'ema_cross'),
         (a, 'buy', '1h', 100, 97, 103, 106, 109, 'tp3_hit', false, now() - interval '1 day', now() - interval '1 day', now() - interval '10 hours', 3, 3, 'ema_cross'),
         (a, 'buy', '1h', 100, 97, 103, 106, 109, 'cancelled', false, now() - interval '1 day', null, now() - interval '10 hours', null, 0, 'ema_cross'),
         (a, 'buy', '1h', 100, 97, 103, 106, 109, 'stopped', false, now() - interval '1 day', now() - interval '1 day', now() - interval '9 hours', -1, 0, 'breakout');
  update signals set provenance = 'manual_backfill' where rule = 'breakout' and published_at > now() - interval '2 days' and status = 'stopped';
  select * into r from live_record;
  assert r.closed_count = before_n + 2, 'two finished signals counted (not the cancelled, not the marked one): ' || r.closed_count;
  assert r.target = 100, 'the target is 100';
  assert r.net_r_final_exit is not null, 'strict figure present';
  update vetting_settings set value = to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') where key = 'gates_live_at';
  assert (select closed_count from live_record) = 0, 'nothing counts from before the gates';
end $$;

-- test: every pipeline call is recorded and its answer is filled in, with the timeout share per day
do $$
declare rid bigint;
begin
  perform invoke_run_pipeline();
  select max(request_id) into rid from pipeline_requests;
  assert rid is not null, 'the call is recorded';
  insert into net._http_response (id, status_code, content, timed_out) values (rid, 200, '{}', false);
  perform invoke_run_pipeline();
  insert into net._http_response (id, status_code, content, timed_out, error_msg) values ((select max(request_id) from pipeline_requests), null, null, true, 'Timeout of 60000 ms');
  perform reconcile_pipeline_requests();
  assert (select calls from pipeline_timeout_report limit 1) = 2 and (select timed_out from pipeline_timeout_report limit 1) = 1, 'one of two timed out';
  assert (select timed_out_percent from pipeline_timeout_report limit 1) = 50.0, 'fifty percent';
  assert not has_table_privilege('authenticated', 'pipeline_requests', 'SELECT'), 'closed to the app';
end $$;

-- test: the service role (the edge function) can write the request log, and the app roles cannot read it
do $$
begin
  assert has_table_privilege('service_role', 'ai_requests', 'INSERT') and has_table_privilege('service_role', 'ai_requests', 'SELECT'), 'the function can log requests';
  assert not has_table_privilege('authenticated', 'ai_requests', 'SELECT') and not has_table_privilege('anon', 'ai_requests', 'INSERT'), 'the app cannot';
end $$;
