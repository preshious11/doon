-- Run with ON_ERROR_STOP in a disposable, socket-only PostgreSQL replay.
begin;
do $$ begin
  assert inet_server_addr() is null and current_setting('listen_addresses') = '';
end $$;

do $$
declare r jsonb;
begin
  insert into provider_calls(provider, credits, called_at)
  select 'twelvedata', 0, statement_timestamp() - interval '15 days' from generate_series(1, 701);
  insert into provider_calls(provider, credits, called_at) values
    ('twelvedata', 0, statement_timestamp() - interval '14 days' + interval '1 minute'),
    ('twelvedata', 0, statement_timestamp() - interval '13 days');
  r := prune_logs();
  assert r ->> 'provider_calls' = '200' and r ->> 'outcome' = 'success', r::text;
  assert (select count(*) from provider_calls) = 503;
  assert (select min(id) from provider_calls) = (select max(id) - 502 from provider_calls);
  assert prune_logs() ->> 'provider_calls' = '200';
  assert prune_logs() ->> 'provider_calls' = '200';
  assert prune_logs() ->> 'provider_calls' = '101';
  assert prune_logs() ->> 'outcome' = 'zero_work';
  assert (select count(*) from provider_calls) = 2, 'near-cutoff and newer rows retained';
end $$;

do $$
declare
  asset uuid := (select id from assets where asset_class = 'crypto' limit 1);
  older timestamptz := now() - interval '20 days';
  newest timestamptz := now() - interval '19 days';
  job bigint := (select jobid from cron.job where jobname = 'prune-logs');
begin
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final) values
    (asset,'1h',older,1,1,1,1,'fixture',true), (asset,'1h',newest,1,1,1,1,'fixture',true);
  insert into rule_runs(asset_id,timeframe,candle_open_time,ran_at) values
    (asset,'1h',older,older), (asset,'1h',newest,newest);
  insert into cron.job_run_details(jobid,status,start_time) values
    (job,'running',older),(job,'succeeded',older);
  assert prune_logs()->>'job_run_details' = '1';
  assert exists (select from cron.job_run_details where jobid = job and status = 'running');
  assert exists (select from rule_runs where asset_id = asset and candle_open_time = newest);
  assert not exists (select from rule_runs where asset_id = asset and candle_open_time = older);
  assert exists (select from candles where asset_id = asset and open_time = older);
end $$;

do $$
declare r jsonb; feed uuid := (select id from sources where kind = 'rss' limit 1);
begin
  insert into ingest_requests(request_id, provider, timeframe, targets, sent_at, done) values
    (-101, 'binance', '1h', '[]', now() - interval '3 days', false),
    (-102, 'binance', '1h', '[]', now() - interval '3 days', false),
    (-103, 'binance', '1h', '[]', now() - interval '3 days', false),
    (-104, 'binance', '1h', '[]', now() - interval '3 days', true),
    (-105, 'binance', '1h', '[]', statement_timestamp() - interval '2 days' + interval '1 minute', false);
  insert into news_requests(request_id, source_id, sent_at) values
    (-111, feed, now() - interval '2 hours'), (-112, feed, now() - interval '2 hours'),
    (-113, feed, now() - interval '2 hours'), (-114, feed, statement_timestamp() - interval '1 hour' + interval '1 minute');
  insert into net.http_request_queue(id, url) values (-101, 'test'), (-111, 'test');
  insert into net._http_response(id,status_code) values (-102, 429), (-112, 304);
  r := doon_retention.prune_ingest(false);
  assert r ->> 'missing_observed' = '1' and r ->> 'deleted' = '1', r::text;
  r := doon_retention.prune_news();
  assert r ->> 'missing_observed' = '1' and r ->> 'deleted' = '0', r::text;
  assert (select count(*) from ingest_requests where request_id < 0 and missing_since is not null) = 1;
  assert (select count(*) from news_requests where request_id < 0 and missing_since is not null) = 1;
  update ingest_requests set missing_since = clock_timestamp() - interval '14 seconds' where request_id = -103;
  assert doon_retention.prune_ingest(false) ->> 'remote_unknown' = '0', 'actual grace has not elapsed';
  update ingest_requests set missing_since = now() - interval '1 minute' where request_id = -103;
  update news_requests set missing_since = now() - interval '1 minute' where request_id = -113;
  assert doon_retention.prune_ingest(false) ->> 'remote_unknown' = '1';
  assert doon_retention.prune_news() ->> 'remote_unknown' = '1';
  assert (select unknown_at is not null and not done from ingest_requests where request_id = -103);
  assert (select unknown_at is not null from news_requests where request_id = -113);
  assert doon_retention.prune_ingest(false) ->> 'deleted' = '0';
  assert doon_retention.prune_news() ->> 'deleted' = '0';
end $$;

-- A late response resolves a previously unknown outcome. Keep the synthetic
-- tracker inside retention long enough to verify that the worker recorded done.
update ingest_requests set sent_at = now() - interval '1 hour',
  targets = (select jsonb_build_array(jsonb_build_object('asset_id',id,'symbol',quote_symbol))
    from assets where is_active and quote_provider = 'binance' order by id limit 1)
where request_id = -103;
insert into net._http_response(id,status_code,content) values
  (-103, 200, (select jsonb_agg(jsonb_build_array(
    (extract(epoch from date_trunc('hour',now()) - n * interval '1 hour') * 1000)::bigint,
    '100','101','99','100','1',
    (extract(epoch from date_trunc('hour',now()) - (n - 1) * interval '1 hour') * 1000 - 1)::bigint)
    order by n desc) from generate_series(1,2) n)::text),
  (-113, 304, null);
select store_news();
do $$ begin
  assert not exists (select 1 from news_requests where request_id = -112);
  assert not exists (select 1 from news_requests where request_id = -113);
end $$;
select ingest_candles();
do $$ begin
  assert (select paused_until > now() from provider_limits where provider = 'binance');
  assert not exists (select 1 from ingest_requests where request_id = -102 and not done);
  assert exists (select 1 from ingest_requests r join candles c on c.asset_id = (r.targets->0->>'asset_id')::uuid
    where r.request_id = -103 and r.done and r.unknown_at is not null and r.response_arrived_at is not null
      and c.timeframe = '1h' and c.open_time = date_trunc('hour', now()) - interval '2 hours'
      and c.validated_close_at = date_trunc('hour', now()) - interval '1 hour');
  update ingest_requests set sent_at = now() - interval '3 days' where request_id = -103;
  assert doon_retention.prune_ingest(false) ->> 'deleted' = '1';
  assert not exists (select 1 from ingest_requests where request_id = -103);
  assert exists (select 1 from ingest_requests where request_id = -101 and not done and unknown_at is null);
  assert exists (select 1 from news_requests where request_id = -111 and unknown_at is null);
end $$;

do $$ begin
  perform vault.create_secret('synthetic-fixture','twelvedata_api_key');
  insert into quote_requests(request_id,assets,sent_at) values
    (-121,'[]',now()-interval '2 hours'),(-122,'[]',now()-interval '2 hours');
  insert into net._http_response(id,status_code) values (-122,204);
  perform refresh_quotes();
  assert exists (select from quote_requests where request_id = -121);
  assert not exists (select from quote_requests where request_id = -122);
end $$;

do $$
begin
  insert into pipeline_requests(request_id, requested_at, answered_at)
  select -200 - n, now() - interval '90 days' + n * interval '1 day', now() - interval '60 days'
  from generate_series(1, 8) n;
  insert into pipeline_requests(request_id, requested_at, answered_at) values
    (-211, now() - interval '90 days', null), (-212, now() - interval '91 days', null);
  insert into pipeline_runs(request_id, requested_at) values (-211, now() - interval '90 days');
  insert into net._http_response(id,status_code) values (-212, 200);
  perform reconcile_pipeline_requests();
  assert exists (select 1 from pipeline_requests where request_id = -211 and error_msg = 'missing_response');
  assert exists (select 1 from pipeline_runs where request_id = -211
    and transport = 'missing_response' and outcome = 'did_not_start');
  assert exists (select 1 from pipeline_requests where request_id = -212 and answered_at is not null);
  assert (select count(*) from pipeline_requests where request_id between -208 and -201) = 6;
  update pipeline_requests set answered_at = now() - interval '60 days' where request_id = -211;
  update pipeline_runs set observed_at = now() - interval '60 days' where request_id = -211;
  perform reconcile_pipeline_requests();
  assert exists (select from pipeline_requests where request_id = -211);
  assert exists (select from pipeline_runs where request_id = -211);

  insert into net._http_response(id,status_code,content) values (-211, 200, 'synthetic-private-response');
  assert reconcile_pipeline_requests() = 1;
  assert exists (select from pipeline_requests where request_id = -211 and status_code = 200 and error_msg is null);
  assert exists (select from pipeline_runs where request_id = -211 and transport = 'answered' and outcome = 'did_not_start');
  assert not exists (select from net._http_response where id = -211);
  assert reconcile_pipeline_requests() = 0;
end $$;

do $$
declare
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  installation_id uuid;
  notification_id uuid;
  recent_challenge uuid;
  cutoff_challenge uuid;
  expired_challenge uuid;
  held_challenge uuid;
  evidence_id uuid;
  evidence_source uuid := (select id from sources limit 1);
  audit_id uuid;
  legal_count integer := (select count(*) from legal_documents);
  signal_count integer;
begin
  insert into auth.users(id) values (account_a), (account_b);
  insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at,expires_at)
  values ((select id from assets where asset_class = 'crypto' limit 1),'buy','1h',100,97,103,106,109,
    'active',false,now(),now()+interval '1 day') returning id into evidence_id;
  select count(*) into signal_count from signals;
  insert into journal_entries(user_id,signal_id,note) values
    (account_a,evidence_id,'first account'), (account_b,evidence_id,'second account');
  insert into signal_sources(signal_id, source_id) values (evidence_id, evidence_source) on conflict do nothing;
  insert into signal_audit(signal_id,action,changed_by,reason,old_values,changed_at)
    values(evidence_id,'delete','fixture','synthetic audit evidence','{}',now()-interval '100 days')
    returning id into audit_id;
  insert into push_installations(verifier, issued_by) values (sha256('fixture'::bytea), account_a)
    returning id into installation_id;
  insert into push_challenges(installation, owner_id, expected, endpoint_hash, platform, created_at, deadline)
    values (installation_id, account_a, gen_random_uuid(), sha256('endpoint'::bytea), 'ios',
      now() - interval '20 minutes', now() - interval '15 minutes') returning id into recent_challenge;
  insert into push_challenges(installation, owner_id, expected, endpoint_hash, platform, created_at, deadline)
    values (installation_id, account_a, gen_random_uuid(), sha256('endpoint'::bytea), 'ios',
      statement_timestamp() - interval '1 day' + interval '1 minute', now() - interval '23 hours') returning id into cutoff_challenge;
  insert into push_challenges(installation, owner_id, expected, endpoint_hash, platform, created_at, deadline)
    values (installation_id, account_a, gen_random_uuid(), sha256('endpoint'::bytea), 'ios',
      now() - interval '25 hours', now() - interval '24 hours') returning id into expired_challenge;
  insert into push_challenges(installation, owner_id, expected, endpoint_hash, platform, created_at, deadline)
    values (installation_id, account_a, gen_random_uuid(), sha256('endpoint'::bytea), 'ios',
      now() - interval '25 hours', now() + interval '1 minute') returning id into held_challenge;
  insert into notification_log(user_id, kind, status, sent_at)
    values (account_b, 'new_signal', 'sent', now() - interval '90 days') returning id into notification_id;
  insert into push_deliveries(log_id,user_id,token,message,status,ticket_id,receipt_deadline) values
    (notification_id,account_b,'ExpoPushToken[active]','{}','receipt_pending','ticket',now()+interval '1 hour'),
    (notification_id,account_b,'ExpoPushToken[unknown]','{}','unknown',null,null);
  assert not reserve_push_challenge(recent_challenge, account_a, 'endpoint',
    encode(sha256('proof'::bytea), 'hex')), 'expired proofs cannot be reserved';
  assert prune_logs() ->> 'push_challenges' = '1';
  assert not exists (select from push_challenges where id = expired_challenge);
  assert exists (select from push_challenges where id = cutoff_challenge);
  assert exists (select from push_challenges where id = recent_challenge);
  assert exists (select from push_challenges where id = held_challenge);
  perform set_config('request.jwt.claim.sub', account_a::text, true);
  set local role authenticated;
  perform delete_my_account();
  reset role;
  assert not exists (select from profiles where id = account_a);
  assert exists (select from profiles where id = account_b);
  assert not exists (select from journal_entries where user_id = account_a);
  assert exists (select from journal_entries where user_id = account_b and note = 'second account');
  assert exists (select from push_installations where id = installation_id and issued_by is null);
  assert exists (select from push_challenges where id = recent_challenge and owner_id is null);
  assert (select count(*) from push_deliveries where log_id = notification_id) = 2;
  assert (select count(*) from legal_documents) = legal_count;
  assert (select count(*) from signals) = signal_count;
  assert exists (select from signal_sources where signal_id = evidence_id and source_id = evidence_source);
  assert exists (select from signal_audit where id = audit_id);
end $$;

create function pg_temp.reject_cleanup() returns trigger language plpgsql as $$
begin
  raise exception 'synthetic cleanup failure';
end $$;
create trigger reject_cleanup before delete on provider_calls execute function pg_temp.reject_cleanup();
do $$
declare
  previous_batch jsonb := (select to_jsonb(t) from doon_retention.scheduled_run t);
  prune_job bigint := (select jobid from cron.job where jobname = 'prune-logs');
begin
  insert into provider_calls(provider,credits,called_at) values ('twelvedata',0,now()-interval '30 days');
  begin
    perform prune_logs();
    raise exception 'missing cleanup exception';
  exception when raise_exception then
    assert sqlerrm = 'synthetic cleanup failure', sqlerrm;
  end;
  assert exists (select from provider_calls where called_at < now()-interval '29 days');
  assert (select to_jsonb(t) from doon_retention.scheduled_run t) = previous_batch;
  insert into cron.job_run_details(jobid,status,start_time,return_message) values
    (prune_job,'failed',now(),'private failure detail');
  assert (select state from doon_retention.health) = 'failed';
  assert (select to_jsonb(h)::text not like '%private failure detail%' from doon_retention.health h);
  update cron.job set active = false where jobid = prune_job;
  assert (select state from doon_retention.health) = 'disabled';
  update cron.job set active = true where jobid = prune_job;
  delete from cron.job_run_details where jobid = prune_job;
  update doon_retention.monitor_start set started_at = now() - interval '4 days';
  assert (select state from doon_retention.health) = 'overdue';
  perform doon_retention.check_schedule();
  assert exists (select from operator_alerts where kind = 'retention_cleanup');
  delete from cron.job where jobid = prune_job;
  assert (select state from doon_retention.health) = 'missing';
end $$;

do $$ begin
  set local role authenticated;
  begin
    perform prune_logs();
    raise exception 'cleanup should not be callable';
  exception when insufficient_privilege then null;
  end;
  assert not has_schema_privilege(current_user, 'doon_retention', 'USAGE');
  assert not has_table_privilege(current_user, 'public.app_errors', 'SELECT');
  perform report_app_error('https://example.test/?session=secret-canary', 'private@example.test',
    'private@example.test', 'android', 'secret-canary');
  reset role;
  assert exists (select from app_errors where message = 'legacy_error' and platform = 'android'
    and stack is null and screen is null and app_version is null);
  assert not exists (select from app_errors e where to_jsonb(e)::text like '%secret-canary%'
    or to_jsonb(e)::text like '%private@example.test%');
end $$;
rollback;
