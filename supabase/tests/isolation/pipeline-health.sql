-- Run only with the repository stand-ins on a fresh socket-only disposable database.
begin;
do $$ begin
 if current_database() !~ '^doon_105_case_[0-9]+$' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from pipeline_runs)
    or to_regclass('net.req_seq') is null then raise exception 'isolated replay required'; end if;
end $$;

do $$ begin
 update operator_settings set value=clock_timestamp()::text where key='pipeline_monitor_started';
 assert (select last_pipeline_success is null from operator_status);
 assert not exists(select from pipeline_job_health where state<>'warming_up');
 perform operator_checks();
 assert not exists(select from operator_alerts where kind='pipeline_stalled');
 perform invoke_run_pipeline();
 assert exists(select from pipeline_runs where outcome='configuration_missing' and request_id is null);
 update operator_settings set value=(now()-interval '1 hour')::text where key='pipeline_monitor_started';
 update cron.job set active=false where jobname='ingest-candles';
 delete from cron.job where jobname='collect-candidates';
 assert (select state='missing' from pipeline_job_health where name='collect-candidates');
 assert (select state='inactive' from pipeline_job_health where name='ingest-candles');
 assert (select state='overdue' from pipeline_job_health where name='run-pipeline-edge');
 perform operator_checks();
 assert exists(select from operator_alerts where kind='pipeline_stalled');
end $$;

-- The required function raises inside its subtransaction. Later stages succeed.
create or replace function ingest_candles() returns void language plpgsql as $$ begin return; end $$;
create or replace function collect_candidates() returns int language plpgsql as $$ begin raise exception 'synthetic-private@example.invalid'; end $$;
create or replace function vet_pending() returns int language sql as $$ select 0 $$;
create or replace function publish_approved() returns int language sql as $$ select 0 $$;
create or replace function track_outcomes() returns int language sql as $$ select 0 $$;
create or replace function run_alert_detector(p_at timestamptz default now()) returns int language sql as $$ select 0 $$;
create or replace function dispatch_pending_pushes() returns int language sql as $$ select 0 $$;
create function pg_temp.simulate_run(ai_state text) returns text language plpgsql as $$
declare run uuid; stage text; optional jsonb;
begin
 insert into pipeline_runs default values returning id into run;
 assert pipeline_start(run);
 foreach stage in array array['ingest_candles','collect_candidates','vet_pending','publish_approved','track_outcomes','detect_alerts','dispatch_pushes'] loop
   assert pipeline_stage(run,stage);
 end loop;
 select jsonb_object_agg(name,jsonb_build_object('state',case when name='ai_explanations' then ai_state else 'success' end,
  'ignored','synthetic-private@example.invalid')) into optional from unnest(array['external_providers','ai_explanations','ai_close_text','sentiment']) name;
 return pipeline_finish(run,optional);
end $$;
do $$ begin
 assert pg_temp.simulate_run('success')='required_failure';
 assert (select last_pipeline_success is null and stages->'dispatch_pushes'->>'state'='success' from operator_status);
 assert (select stages::text not like '%synthetic-private%' from operator_status);
end $$;
create or replace function collect_candidates() returns int language sql as $$ select 0 $$;
do $$ begin
 assert pg_temp.simulate_run('failed')='partial_failure';
 assert pg_temp.simulate_run('success')='zero_work';
 assert (select last_pipeline_success is not null and consecutive_failures=0 from operator_status);
 assert safe_failure_history('[{"reason":"provider: https://test.invalid/?key=CANARY","text":"synthetic-private@example.invalid"}]')='[{"reason":"provider: unavailable"}]';
 assert not has_table_privilege('authenticated','pipeline_runs','SELECT');
 assert not has_function_privilege('anon','pipeline_start(uuid)','EXECUTE');
end $$;

do $$ declare rid bigint:=-443; prior timestamptz; begin
 select last_pipeline_success into prior from operator_status;
 insert into pipeline_requests(request_id,requested_at) values(rid,now()-interval '4 minutes');
 insert into pipeline_runs(request_id,requested_at) values(rid,now()-interval '4 minutes');
 perform reconcile_pipeline_requests();
 assert exists(select from pipeline_runs where request_id=rid and outcome='did_not_start' and transport='missing_response' and finished_at is null);
 insert into net._http_response(id,status_code,content,error_msg) values(rid,200,'synthetic-private@example.invalid','CANARY');
 perform reconcile_pipeline_requests();
 assert not exists(select from net._http_response where id=rid);
 assert exists(select from pipeline_requests where request_id = rid and status_code = 200 and error_msg = 'transport_error');
 assert exists(select from pipeline_runs where request_id = rid and outcome = 'did_not_start' and transport = 'transport_failure');
 assert (select last_pipeline_success=prior from operator_status);
end $$;

do $$ declare id bigint; begin
 delete from operator_alerts;
 insert into operator_settings(key,value) values ('email','synthetic@example.invalid'),('push_token','synthetic-token')
 on conflict(key) do update set value=excluded.value;
 perform vault.create_secret('synthetic','resend_api_key');
 id:=raise_operator_alert('synthetic','Synthetic alert','warning');
 assert dispatch_operator_alerts()=2;
 assert (select count(*)=2 from operator_alert_attempts where state='queued');
 insert into net._http_response(id,status_code,content)
 select request_id,case channel when 'email' then 429 else 200 end,case channel when 'email' then '{}' else '{"data":{"status":"ok","id":"mock"}}' end
 from operator_alert_attempts;
 perform dispatch_operator_alerts();
 assert exists(select from operator_alert_attempts where state='retryable');
 update operator_alert_attempts set queued_at=clock_timestamp()-interval '6 minutes';
 assert dispatch_operator_alerts()=1;
 assert (select count(*)=1 from operator_alert_attempts where channel='push');
 update operator_alert_attempts set queued_at=clock_timestamp()-interval '6 minutes';
 assert dispatch_operator_alerts()=0;
 assert exists(select from operator_alert_attempts where channel='email' and state='unknown');
 assert (select status='partial' from operator_alerts);
 assert dispatch_operator_alerts()=0;
end $$;

do $$ declare alert bigint; begin
 delete from operator_alerts;
 alert:=raise_operator_alert('retry_limit','Synthetic alert','warning');
 assert dispatch_operator_alerts()=2;
 insert into net._http_response(id,status_code,content)
 select request_id,case channel when 'email' then 400 else 429 end,'{}' from operator_alert_attempts;
 update operator_alert_attempts set queued_at=now()-interval '6 minutes';
 assert dispatch_operator_alerts()=1;
 insert into net._http_response(id,status_code) select request_id,429 from operator_alert_attempts where state='queued';
 update operator_alert_attempts set queued_at=now()-interval '6 minutes';
 assert dispatch_operator_alerts()=1;
 insert into net._http_response(id,status_code) select request_id,429 from operator_alert_attempts where state='queued';
 assert dispatch_operator_alerts()=0;
 assert (select max(attempt)=3 from operator_alert_attempts where channel='push');
 assert (select count(*)=1 from operator_alert_attempts where channel='email');
 assert (select status='failed' from operator_alerts where id=alert);
end $$;

do $$ begin
 delete from pipeline_runs;
 delete from circuit_events;
 insert into pipeline_runs(outcome,requested_at) select 'required_failure',now()-interval '30 minutes'+i*interval '1 second' from generate_series(1,6) i;
 assert circuit_check() like '%pipeline failed%';
 update circuit_events set at=now()-interval '20 minutes';
 assert circuit_auto_recover() is null;
 insert into pipeline_requests(request_id,status_code,answered_at) values(-101,200,now());
 assert circuit_auto_recover() is null;
 assert pg_temp.simulate_run('failed')='partial_failure';
 update circuit_events set at=now()-interval '1 minute';
 assert circuit_auto_recover() is null;
 update circuit_events set at=now()-interval '20 minutes';
 assert circuit_auto_recover()='turned back on';
 update app_flags set value='true' where key='circuit_breaker_tripped';
 update app_flags set value='false' where key='circuit_breaker_tripped';
 assert (select value='false' from app_flags where key='circuit_breaker_tripped');
end $$;


do $$ declare asset uuid; signal uuid; unsafe jsonb:='[{"reason":"provider: https://example.invalid/?key=CANARY","text":"synthetic-private@example.invalid"}]'; begin
 select id into strict asset from assets order by id limit 1;
 insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample)
 values(asset,'buy','1h',100,97,103,106,109,'active',true) returning id into signal;
 update signals set close_text_failures=unsafe,explanation_failures=unsafe where id=signal;
 assert (select close_text_failures='[{"reason":"provider: unavailable"}]' and explanation_failures=close_text_failures from signals where id=signal);
 perform record_provider_call('freecryptoapi',0,'synthetic-private@example.invalid');
 assert exists(select from provider_alerts where provider='freecryptoapi' and message='provider_unavailable');
end $$;

do $$ declare rid bigint; begin
 insert into operator_settings(key,value) values('pipeline_endpoint','https://synthetic.supabase.co/functions/v1/run-pipeline');
 perform vault.create_secret('synthetic-key','pipeline_cron_secret');
 perform invoke_run_pipeline();
 select request_id into strict rid from pipeline_runs where outcome='queued';
 assert exists(select from pipeline_requests where request_id=rid);
 insert into net._http_response(id,status_code,error_msg,timed_out) values(rid,null,'CANARY',true);
 perform reconcile_pipeline_requests();
 assert exists(select from pipeline_runs where request_id=rid and transport='timeout');
 assert exists(select from pipeline_requests where request_id=rid and error_msg='transport_error');
end $$;

-- Prove report access and write denial even in a writable transaction.
revoke usage on schema public from public;
do $$ begin execute format('revoke temporary on database %I from public',current_database()); end $$;
set local role doon_monitor;
do $$ begin
 perform 1 from doon_reporting.operator_status;
 begin insert into public.pipeline_requests(request_id) values(-912);
 raise exception 'operator write was permitted'; exception when insufficient_privilege then null; end;
end $$;
rollback;
