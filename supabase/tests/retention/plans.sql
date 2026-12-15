-- Compare the bounded candidate searches with and without the new indexes.
begin;
do $$ begin
  assert inet_server_addr() is null and current_setting('listen_addresses') = '';
end $$;

insert into provider_calls(provider,credits,called_at)
select 'twelvedata',0,now() - case when n <= 1000 then interval '16 days' else interval '1 day' end
from generate_series(1,100000) n;
insert into news_requests(request_id,source_id,sent_at)
select -n,(select id from sources where kind='rss' limit 1),
  now() - case when n <= 1000 then interval '2 hours' else interval '1 minute' end
from generate_series(1,100000) n;
insert into rule_runs(asset_id,timeframe,candle_open_time,ran_at)
select (select id from assets limit 1),'1h',now() - n * interval '1 hour',
  now() - case when n <= 1000 then interval '16 days' else interval '1 day' end
from generate_series(1,100000) n;
insert into pipeline_requests(request_id,requested_at,answered_at)
select -n,now()-interval '40 days',case when n <= 1000 then now()-interval '40 days' end
from generate_series(1,100000) n;
analyze provider_calls;
analyze news_requests;
analyze rule_runs;
analyze pipeline_requests;

create function pg_temp.candidate_plans() returns setof text language plpgsql as $$
begin
  return query explain (analyze,buffers,costs off,timing off)
    select id from provider_calls where called_at < now()-interval '14 days' order by called_at,id limit 500;
  return query explain (analyze,buffers,costs off,timing off)
    select request_id from news_requests where sent_at < now()-interval '1 hour' order by sent_at,request_id limit 250;
  return query explain (analyze,buffers,costs off,timing off)
    select asset_id,timeframe,candle_open_time from rule_runs where ran_at < now()-interval '14 days'
    order by ran_at,asset_id,timeframe,candle_open_time limit 500;
  return query explain (analyze,buffers,costs off,timing off)
    select request_id from pipeline_requests where answered_at < now()-interval '30 days'
    and requested_at < now()-interval '30 days' order by answered_at,request_id limit 500;
end $$;

select 'With DOON-110 indexes';
select * from pg_temp.candidate_plans();
drop index provider_calls_retention, news_requests_retention, rule_runs_retention, pipeline_requests_answered_retention;
select 'With the main index set';
select * from pg_temp.candidate_plans();
rollback;

-- The remaining tests require top-level CALL, exactly as scheduled by pg_cron.
-- The database is a disposable clone because the procedure commits test data.
create temporary table batch_deletions(xid bigint, target text, rows integer);
create function pg_temp.capture_batch() returns trigger language plpgsql as $$
begin
  insert into batch_deletions
  select txid_current(), tg_table_name, count(*) from removed having count(*) > 0;
  return null;
end $$;
create trigger capture_retention_batch after delete on public.provider_calls
  referencing old table as removed for each statement execute function pg_temp.capture_batch();
create trigger capture_retention_batch after delete on cron.job_run_details
  referencing old table as removed for each statement execute function pg_temp.capture_batch();
create trigger capture_retention_batch after delete on public.push_challenges
  referencing old table as removed for each statement execute function pg_temp.capture_batch();
create trigger capture_retention_batch after delete on public.ingest_requests
  referencing old table as removed for each statement execute function pg_temp.capture_batch();
create trigger capture_retention_batch after delete on public.rule_runs
  referencing old table as removed for each statement execute function pg_temp.capture_batch();

insert into provider_calls(provider,credits,called_at)
select 'twelvedata',0,now()-interval '16 days' from generate_series(1,81000);
insert into cron.job_run_details(jobid,status,start_time)
select j.jobid,'succeeded',now()-interval '16 days' from cron.job j
cross join generate_series(1,26000) where j.jobname='prune-logs';
insert into push_installations(verifier) values (sha256('plan-fixture'::bytea));
insert into push_challenges(installation,expected,endpoint_hash,platform,created_at,deadline)
select i.id,i.generation,sha256(n::text::bytea),'ios',now()-interval '26 hours',now()-interval '25 hours'
from push_installations i cross join generate_series(1,46000) n;
insert into ingest_requests(request_id,provider,timeframe,targets,sent_at,done)
select -n,'binance','1h','[]',now()-interval '16 days',true from generate_series(1,251) n;
insert into rule_runs(asset_id,timeframe,candle_open_time,ran_at)
select (select id from assets limit 1),'1h',now() - n * interval '1 hour',now()-interval '16 days'
from generate_series(1,501) n;
analyze provider_calls;
analyze cron.job_run_details;
analyze push_challenges;
select 'Saturated nightly run with one committed transaction per batch';
\timing on
call doon_retention.run_nightly();
\timing off
select outcome, counts, batch_count, max_batch_ms, max_challenge_lock_ms,
  extract(epoch from completed_at - started_at) * 1000 as invocation_ms
from doon_retention.scheduled_run;
select count(distinct xid) as committed_delete_transactions, sum(rows) as deleted_rows from batch_deletions;
do $$ begin
  assert (select sum(rows) from batch_deletions) = 150750;
  assert (select max(total) from (select sum(rows) total from batch_deletions group by xid) b) = 1000;
  assert not exists (select from batch_deletions group by xid having count(distinct target) > 1);
  assert (select max(rows) from batch_deletions where target='push_challenges') = 200;
  assert (select count(distinct xid) from batch_deletions) = 332;
  assert (select outcome = 'saturated' and saturated from doon_retention.scheduled_run);
  assert (select count(*) from provider_calls) = 1000;
  assert (select count(*) from cron.job_run_details) = 1000;
  assert (select count(*) from push_challenges) = 1000;
  assert (select count(*) from ingest_requests) = 1;
  assert (select count(*) from rule_runs) = 1;
end $$;

-- An explicit transaction cannot run the scheduler procedure. The failed
-- initial update must not replace the previous durable outcome.
begin;
\set ON_ERROR_STOP off
call doon_retention.run_nightly();
\set transaction_state :SQLSTATE
\set ON_ERROR_STOP on
rollback;
select set_config('doon.test_transaction_state', :'transaction_state', false);
do $$ begin
  assert current_setting('doon.test_transaction_state') = '2D000';
  assert (select outcome from doon_retention.scheduled_run) = 'saturated';
end $$;
call doon_retention.run_nightly();
do $$ begin
  assert (select outcome from doon_retention.scheduled_run) = 'success';
  assert not exists (select from push_challenges);
  assert not exists (select from provider_calls);
  assert not exists (select from ingest_requests);
end $$;
call doon_retention.run_nightly();
do $$ begin
  assert (select outcome from doon_retention.scheduled_run) = 'zero_work';
end $$;

-- Force the second table to fail. The first provider batch must already
-- have committed when the error is raised. The next invocation resumes it.
insert into provider_calls(provider,credits,called_at)
select 'twelvedata',0,now()-interval '16 days' from generate_series(1,1200);
insert into cron.job_run_details(jobid,status,start_time)
select jobid,'succeeded',now()-interval '16 days' from cron.job where jobname='prune-logs';
create function pg_temp.fail_nightly_cron() returns trigger language plpgsql as $$
begin
  raise exception 'synthetic second-batch error';
end $$;
create trigger fail_nightly_cron before delete on cron.job_run_details
  for each row execute function pg_temp.fail_nightly_cron();
\set ON_ERROR_STOP off
call doon_retention.run_nightly();
\set failure_state :SQLSTATE
\set ON_ERROR_STOP on
select set_config('doon.test_failure_state', :'failure_state', false);
do $$ begin
  assert current_setting('doon.test_failure_state') = 'P0001';
  assert (select outcome='failed' and counts->>'provider_calls'='1000'
    and batch_count=1 and failure_sqlstate='P0001' from doon_retention.scheduled_run);
  assert (select count(*) from provider_calls) = 200;
  assert (select count(*) from cron.job_run_details) = 1;
  assert (select state from doon_retention.health) = 'failed';
end $$;
drop trigger fail_nightly_cron on cron.job_run_details;
call doon_retention.run_nightly();
do $$ begin
  assert (select outcome='success' and counts->>'provider_calls'='200'
    and counts->>'job_run_details'='1' from doon_retention.scheduled_run);
  assert not exists (select from provider_calls);
  assert not exists (select from cron.job_run_details);
end $$;
