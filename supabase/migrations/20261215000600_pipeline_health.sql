-- Server identities and run times remain independent of pg_net observation time.
create table pipeline_runs (
 id uuid primary key default gen_random_uuid(), request_id bigint unique,
 requested_at timestamptz not null default clock_timestamp(), started_at timestamptz, finished_at timestamptz,
 lease_until timestamptz, observed_at timestamptz,
 transport text not null default 'queued' check (transport in ('queued','not_queued','answered','timeout','transport_failure','missing_response')),
 outcome text not null default 'queued' check (outcome in ('queued','running','skipped_overlap','lease_expired','configuration_missing','enqueue_failed','did_not_start','success','zero_work','partial_failure','required_failure')),
 stages jsonb not null default '{}'
);
alter table pipeline_runs enable row level security;
revoke all on pipeline_runs from public,anon,authenticated,service_role;
create unique index pipeline_single_running on pipeline_runs(outcome) where outcome='running';
create index pipeline_runs_time on pipeline_runs(requested_at desc);
insert into operator_settings(key,value) values('pipeline_monitor_started',clock_timestamp()::text) on conflict do nothing;

create or replace function invoke_run_pipeline() returns void language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare run uuid; rid bigint; endpoint text; secret text;
begin
 insert into pipeline_runs default values returning id into run;
 select value into endpoint from operator_settings where key='pipeline_endpoint';
 begin
   secret:=get_secret('pipeline_cron_secret');
 exception when others then secret:=null; end;
 if endpoint is null or endpoint !~ '^https://[a-z0-9-]+[.]supabase[.]co/functions/v1/run-pipeline$' or nullif(secret,'') is null then
   update pipeline_runs set outcome='configuration_missing',transport='not_queued',finished_at=clock_timestamp() where id=run;
   return;
 end if;
 begin
   rid:=net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),
     body:=jsonb_build_object('run_id',run),timeout_milliseconds:=60000);
   insert into pipeline_requests(request_id) values(rid);
   update pipeline_runs set request_id=rid where id=run;
 exception when others then
   update pipeline_runs set outcome='enqueue_failed',transport='not_queued',finished_at=clock_timestamp() where id=run;
 end;
end $$;

create function pipeline_start(p_run uuid) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtext('doon.pipeline.lease'));
 update pipeline_runs set outcome='lease_expired',observed_at=clock_timestamp() where outcome='running' and lease_until<=clock_timestamp();
 if exists(select from pipeline_runs where outcome='running') then
   update pipeline_runs set outcome='skipped_overlap',finished_at=clock_timestamp() where id=p_run and outcome='queued';
   return false;
 end if;
 update pipeline_runs set outcome='running',started_at=clock_timestamp(),lease_until=clock_timestamp()+interval '2 minutes'
 where id=p_run and outcome='queued' and requested_at>clock_timestamp()-interval '2 minutes';
 return found;
end $$;

-- Required operations and their evidence commit together. An expired invocation cannot begin another operation.
create function pipeline_stage(p_run uuid,p_stage text) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare n integer:=0; state text:='success'; start_time timestamptz:=clock_timestamp(); r pipeline_runs;
begin
 select * into r from pipeline_runs where id=p_run for update;
 if not found or r.outcome<>'running' or r.lease_until<=clock_timestamp() then return false; end if;
 if r.stages ? p_stage then return true; end if;
 if p_stage not in ('ingest_candles','collect_candidates','vet_pending','publish_approved','track_outcomes','detect_alerts','dispatch_pushes') then raise exception 'invalid stage'; end if;
 begin
   case p_stage
   when 'ingest_candles' then
     n:=pg_stat_get_xact_tuples_inserted('public.ingest_requests'::regclass)+pg_stat_get_xact_tuples_updated('public.ingest_requests'::regclass);
     perform ingest_candles();
     n:=pg_stat_get_xact_tuples_inserted('public.ingest_requests'::regclass)+pg_stat_get_xact_tuples_updated('public.ingest_requests'::regclass)-n;
   when 'collect_candidates' then n:=collect_candidates();
   when 'vet_pending' then n:=vet_pending();
   when 'publish_approved' then n:=publish_approved();
   when 'track_outcomes' then n:=track_outcomes();
   when 'detect_alerts' then n:=run_alert_detector();
   when 'dispatch_pushes' then n:=dispatch_pending_pushes();
   end case;
 exception when others then state:='failed'; n:=0; end;
 update pipeline_runs set stages=stages||jsonb_build_object(p_stage,jsonb_build_object('state',state,'count',n,
   'ms',floor(extract(epoch from clock_timestamp()-start_time)*1000))) where id=p_run;
 return true;
end $$;
create function pipeline_finish(p_run uuid,p_optional jsonb) returns text language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r pipeline_runs; name text; st jsonb; result text:='success'; stages_out jsonb:='{}'; field text; cleaned jsonb; v int; work int:=0; provider text; counters jsonb;
begin
 select * into r from pipeline_runs where id=p_run for update;
 if not found or r.outcome<>'running' or r.lease_until<=clock_timestamp() then return 'lease_lost'; end if;
 foreach name in array array['external_providers','ai_explanations','ai_close_text','sentiment'] loop
   st:=p_optional->name;
   if coalesce(st->>'state','') not in ('success','skipped','failed') then raise exception 'invalid stage outcome'; end if;
   cleaned:=jsonb_build_object('state',st->>'state');
   foreach field in array array['attempted','stored','failed','rate_limited','skipped','ms'] loop
     v:=coalesce((st->>field)::integer,0);
     if v<0 then raise exception 'invalid stage count'; end if;
     cleaned:=cleaned||jsonb_build_object(field,v);
   end loop;
   if name='external_providers' and st ? 'providers' then
     foreach provider in array array['freecryptoapi','alphavantage','finnhub'] loop
       counters:='{}';
       foreach field in array array['attempted','stored','failed','rate_limited','skipped'] loop
         v:=(st #>> array['providers',provider,field])::integer;
         if v is null or v<0 then raise exception 'invalid provider count'; end if;
         counters:=counters||jsonb_build_object(field,v);
       end loop;
       cleaned:=jsonb_set(cleaned,'{providers}',coalesce(cleaned->'providers','{}')||jsonb_build_object(provider,counters));
     end loop;
   end if;
   stages_out:=stages_out||jsonb_build_object(name,cleaned);
   work:=work+(cleaned->>'stored')::int;
   if st->>'state'='failed' then result:='partial_failure'; end if;
 end loop;
 foreach name in array array['ingest_candles','collect_candidates','vet_pending','publish_approved','track_outcomes','detect_alerts','dispatch_pushes'] loop
   if r.stages->name->>'state' is distinct from 'success' then result:='required_failure'; end if;
   work:=work+coalesce((r.stages->name->>'count')::int,0);
 end loop;
 if work=0 and result='success' then result:='zero_work'; end if;
 update pipeline_runs set outcome=result,stages=stages||stages_out,finished_at=clock_timestamp() where id=p_run;
 return result;
end $$;
revoke all on function pipeline_start(uuid),pipeline_stage(uuid,text),pipeline_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function pipeline_start(uuid),pipeline_stage(uuid,text),pipeline_finish(uuid,jsonb) to service_role;

create or replace function reconcile_pipeline_requests() returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare n int;
begin
 update pipeline_requests p set status_code=r.status_code,timed_out=coalesce(r.timed_out,false),
 error_msg=case when r.error_msg is not null then 'transport_error' end,answered_at=clock_timestamp()
 from net._http_response r where r.id=p.request_id and p.answered_at is null;
 get diagnostics n=row_count;
 delete from net._http_response nr using pipeline_requests pr
 where nr.id=pr.request_id and pr.answered_at is not null;
 update pipeline_runs r set observed_at=p.answered_at, transport=case when p.timed_out then 'timeout'
 when p.status_code is not null and p.error_msg is null then 'answered' else 'transport_failure' end
 from pipeline_requests p where p.request_id=r.request_id and p.answered_at is not null and r.transport='queued';
 update pipeline_runs set transport='missing_response',observed_at=clock_timestamp()
 where transport='queued' and requested_at<clock_timestamp()-interval '2 minutes';
 update pipeline_runs set outcome='did_not_start',observed_at=clock_timestamp()
 where outcome='queued' and requested_at<clock_timestamp()-interval '2 minutes';
 update pipeline_runs set outcome='lease_expired',observed_at=clock_timestamp() where outcome='running' and lease_until<=clock_timestamp();
 update pipeline_requests set error_msg='missing_response',answered_at=clock_timestamp()
 where answered_at is null and requested_at < clock_timestamp()-interval '2 minutes';
 delete from pipeline_requests where answered_at < now()-interval '30 days';
 delete from pipeline_runs where coalesce(finished_at,observed_at)<now()-interval '30 days' and outcome not in ('queued','running') and transport<>'queued';
 return n;
end $$;
update pipeline_requests set error_msg='transport_error' where error_msg is not null;
create view pipeline_job_health as
select expected.name, case when clock_timestamp()<(select value::timestamptz from operator_settings where key='pipeline_monitor_started')+interval '20 minutes' then 'warming_up'
 when j.jobid is null then 'missing' when not j.active then 'inactive'
 when recent.started is null or recent.started<clock_timestamp()-expected.grace then 'overdue' else 'current' end as state
from (values ('run-pipeline-edge',interval '12 minutes'),('reconcile-pipeline-requests',interval '5 minutes'),
 ('circuit-auto-recover',interval '5 minutes'),('operator-checks',interval '12 minutes'),('dispatch-operator-alerts',interval '5 minutes'),
 ('ingest-candles',interval '5 minutes'),('collect-candidates',interval '12 minutes'),('vet-candidates',interval '12 minutes'),
 ('publish-approved',interval '5 minutes'),('track-outcomes',interval '5 minutes'),('detect-alerts',interval '12 minutes'),
 ('dispatch-pushes',interval '5 minutes')) expected(name,grace)
left join cron.job j on j.jobname=expected.name
left join lateral (select max(start_time) started from cron.job_run_details where jobid=j.jobid) recent on true;

create view pipeline_failure_streak as
with ordered as (select outcome,count(*) filter(where outcome in ('success','zero_work','partial_failure'))
 over(order by requested_at desc,id desc) successes from pipeline_runs where outcome not in ('skipped_overlap','queued','running'))
select count(*)::int failures from ordered where successes=0;
revoke all on pipeline_failure_streak,pipeline_job_health from public,anon,authenticated;

create or replace function circuit_reason() returns text
language plpgsql stable security definer set search_path = public, cron as $$
declare reason text; n int; lim int;
begin
  -- 1. The pipeline failed or timed out several times in a row.
  lim := coalesce(vet_setting('breaker_failures_in_row', null), 6);
  select failures into n from pipeline_failure_streak;
  if n >= lim then
    return 'the pipeline failed or timed out ' || lim::int || ' times in a row';
  end if;

  -- 2. Too many signals published in the last hour.
  lim := coalesce(vet_setting('breaker_max_published_per_hour', null), 8);
  select count(*) into n from signals where not is_sample and published_at > now() - interval '1 hour';
  if n > lim then return n || ' signals were published in one hour (limit ' || lim::int || ')'; end if;

  -- 3. A price jump beyond the bad-tick limit on several assets at once.
  lim := coalesce(vet_setting('breaker_jump_assets', null), 5);
  select count(*) into n from (
    select c.asset_id from candles c where c.timeframe = '1h' and c.is_final and c.open_time > now() - interval '3 hours'
      and exists (select 1 from candles p where p.asset_id = c.asset_id and p.timeframe = '1h' and p.is_final and p.open_time = c.open_time - interval '1 hour'
                  and abs(c.close - p.close) / nullif(p.close, 0) * 100 > coalesce(vet_setting('breaker_jump_percent', null), 20))
    group by c.asset_id) j;
  if n >= lim then return n || ' assets jumped more than ' || coalesce(vet_setting('breaker_jump_percent', null), 20)::int || ' percent in one candle'; end if;

  -- 4. Scheduled jobs failing. Not during a database update. "Job startup timeout" means the database was too busy to start a job that minute;
  --    the job simply runs again the next minute, so it counts only when it keeps happening over several different minutes.
  if not in_maintenance() then
    lim := coalesce(vet_setting('breaker_db_errors', null), 5);
    select count(*) into n from cron.job_run_details
      where status = 'failed' and start_time > now() - interval '15 minutes' and coalesce(return_message, '') not ilike '%startup timeout%';
    if n >= lim then return n || ' scheduled database jobs failed in 15 minutes'; end if;
    lim := coalesce(vet_setting('breaker_startup_timeout_minutes', null), 5);
    select count(distinct date_trunc('minute', start_time)) into n from cron.job_run_details
      where status = 'failed' and start_time > now() - interval '15 minutes' and return_message ilike '%startup timeout%';
    if n >= lim then return 'scheduled database jobs could not start in ' || n || ' different minutes out of 15'; end if;
  end if;

  return null;
end $$;
revoke all on function circuit_reason() from public, anon, authenticated;

create or replace function circuit_auto_recover() returns text
language plpgsql security definer set search_path = public, cron as $$
declare last_trip record; wait_min int; max_per_day int; n int; still text;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') <> 'true' then return null; end if;
  select at, reason into last_trip from circuit_events where reason not ilike 'turned back on%' order by at desc limit 1;
  if last_trip is null or not circuit_reason_self_clears(last_trip.reason) then return null; end if;
  wait_min := coalesce(vet_setting('breaker_auto_reset_minutes', null), 15);
  if now() - last_trip.at < make_interval(mins => wait_min) then return null; end if;
  -- A pipeline trip needs positive evidence from the latest terminal execution.
  if last_trip.reason like 'the pipeline failed or timed out %' and not coalesce((
    select outcome in ('success','partial_failure','zero_work') and started_at >= last_trip.at
      and finished_at > now() - interval '20 minutes'
    from pipeline_runs where outcome not in ('queued','running','skipped_overlap')
    order by requested_at desc,id desc limit 1),false) then return null; end if;
  still := circuit_reason();
  if still is not null then return null; end if;
  max_per_day := coalesce(vet_setting('breaker_auto_resets_per_day', null), 3);
  select count(*) into n from circuit_events where reason ilike 'turned back on automatically%' and at > now() - interval '24 hours';
  if n >= max_per_day then
    perform raise_operator_alert('circuit_breaker_stuck', 'The circuit breaker tripped again (' || last_trip.reason || ') after turning itself back on ' || n ||
      ' times today. It now stays stopped until you turn it back on.', 'critical', interval '6 hours');
    return null;
  end if;
  update app_flags set value = 'false', updated_at = now() where key = 'circuit_breaker_tripped';
  insert into circuit_events (reason) values ('turned back on automatically: ' || last_trip.reason || ' has cleared');
  perform raise_operator_alert('circuit_breaker_reset', 'Publishing is back on. The circuit breaker turned itself back on because the problem that tripped it (' ||
    last_trip.reason || ') has been gone for ' || wait_min || ' minutes.', 'info', interval '5 minutes');
  return 'turned back on';
end $$;
revoke all on function circuit_auto_recover() from public, anon, authenticated;

create or replace function operator_checks() returns integer
language plpgsql security definer set search_path = public as $$
declare n int; m int; raised int := 0; id bigint;
begin
  perform circuit_check();
  if exists(select from pipeline_job_health where state in ('missing','inactive','overdue')) then
    id := raise_operator_alert('pipeline_scheduler','One or more monitored jobs require attention.','critical',interval '1 hour');
    if id is not null then raised:=raised+1; end if;
  end if;
  if clock_timestamp()>(select value::timestamptz from operator_settings where key='pipeline_monitor_started')+interval '20 minutes'
     and not exists(select from pipeline_runs where outcome in ('success','partial_failure','zero_work') and finished_at>clock_timestamp()-interval '20 minutes') then
    id := raise_operator_alert('pipeline_stalled', 'No run completed its required stages in the last 20 minutes.', 'critical', interval '1 hour'); if id is not null then raised := raised + 1; end if;
  end if;
  select count(*) filter (where status in ('failed', 'gave_up')), count(*) filter (where status in ('delivered', 'failed', 'gave_up')) into n, m from push_deliveries where created_at > now() - interval '24 hours';
  if m >= 10 and 100.0 * n / m > coalesce(vet_setting('push_failure_alert_percent', null), 30) then
    id := raise_operator_alert('push_failures', 'More than ' || coalesce(vet_setting('push_failure_alert_percent', null), 30)::int || ' percent of pushes failed in the last day.', 'warning', interval '12 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  select count(*) into n from ai_requests where at > (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  if n >= coalesce(vet_setting('gemini_alert_requests', null), 400) or exists (select 1 from ai_requests where rate_limited and at > now() - interval '1 hour') then
    id := raise_operator_alert('gemini_quota', 'The text provider is near or at its daily limit (' || n || ' requests today). Signals still publish with measured facts.', 'warning', interval '12 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  if pg_database_size(current_database()) > coalesce(vet_setting('db_size_alert_mb', null), 400) * 1024 * 1024 then
    id := raise_operator_alert('database_size', 'The database is close to the size limit of the plan.', 'warning', interval '24 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  return raised;
end $$;
revoke all on function operator_checks() from public, anon, authenticated;

create table operator_alert_attempts (
 id bigint generated always as identity primary key, alert_id bigint not null references operator_alerts on delete cascade,
 channel text not null check(channel in ('push','email')), attempt int not null check(attempt between 1 and 3),
 request_id bigint unique, enqueue_outcome text generated always as (case when request_id is null then 'enqueue_failed' else 'queued' end) stored, queued_at timestamptz not null default clock_timestamp(),
 state text not null check(state in ('queued','provider_accepted','rejected','unknown','retryable')),
 unique(alert_id,channel,attempt)
);
alter table operator_alert_attempts enable row level security;
revoke all on operator_alert_attempts from public,anon,authenticated;
alter table operator_alerts drop constraint operator_alerts_status_check;
alter table operator_alerts add check(status in ('pending','sent','failed','queued','provider_accepted','unknown','partial'));
-- Historical 'sent' rows only prove local submission.
update operator_alerts set status='unknown',sent_at=null where status='sent';
create or replace function dispatch_operator_alerts() returns integer language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare a operator_alerts; ch text; dest text; api_key text; prior operator_alert_attempts; rid bigint; n integer:=0; response record; body jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtext('doon.operator.alerts')) then return 0; end if;
 for response in select t.id,t.channel,r.status_code,r.content,r.timed_out,r.error_msg from operator_alert_attempts t join net._http_response r on r.id=t.request_id where t.state='queued' loop
   begin body:=response.content::jsonb; exception when invalid_text_representation then body:=null; end;
   update operator_alert_attempts set state=case
     when response.timed_out or response.error_msg is not null then 'unknown' when response.status_code=429 and attempt<3 then 'retryable'
     when response.status_code=408 then 'unknown'
     when response.status_code between 400 and 499 then 'rejected'
     when response.status_code between 200 and 299 and
        (channel='email' and jsonb_typeof(body->'id')='string' and nullif(body->>'id','') is not null or channel='push' and
         coalesce(body->'data'->0,body->'data')->>'status'='ok' and nullif(coalesce(body->'data'->0,body->'data')->>'id','') is not null) then 'provider_accepted'
     when channel='push' and coalesce(body->'data'->0,body->'data')->>'status'='error' then 'rejected'
     else 'unknown' end where id=response.id;
 end loop;
 delete from net._http_response nr using operator_alert_attempts t
 where nr.id=t.request_id and t.state<>'queued';
 update operator_alert_attempts set state='unknown' where state='queued' and queued_at<clock_timestamp()-interval '5 minutes';
 for a in select * from operator_alerts where status in ('pending','queued') order by at for update skip locked loop
   foreach ch in array array['push','email'] loop
     select * into prior from operator_alert_attempts where alert_id=a.id and channel=ch order by attempt desc limit 1;
     if found and (prior.state<>'retryable' or prior.queued_at>clock_timestamp()-interval '2 minutes'*prior.attempt) then continue; end if;
     select value into dest from operator_settings where operator_settings.key=case ch when 'push' then 'push_token' else 'email' end;
     if nullif(dest,'') is null then
       if prior.state='retryable' then update operator_alert_attempts set state='rejected' where id=prior.id; end if;
       continue;
     end if;
     begin
     if ch='email' then
       api_key:=get_secret('resend_api_key'); if nullif(api_key,'') is null then raise exception 'channel_unconfigured'; end if;
       rid:=net.http_post(url:='https://api.resend.com/emails',headers:=jsonb_build_object('Authorization','Bearer '||api_key,'Content-Type','application/json'),
        body:=jsonb_build_object('from','Doon alerts <onboarding@resend.dev>','to',jsonb_build_array(dest),'subject','Doon operator alert','text','Check the restricted operator status.'));
     else
       rid:=net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:='{"Content-Type":"application/json"}',
        body:=jsonb_build_object('to',dest,'title','Doon operator alert','body','Check the restricted operator status.'));
     end if;
     if rid is null then raise exception 'enqueue_failed'; end if;
     exception when others then
       insert into operator_alert_attempts(alert_id,channel,attempt,state)
       values(a.id,ch,coalesce(prior.attempt,0)+1,case when coalesce(prior.attempt,0)<2 then 'retryable' else 'rejected' end);
       continue;
     end;
     insert into operator_alert_attempts(alert_id,channel,attempt,request_id,state) values(a.id,ch,coalesce(prior.attempt,0)+1,rid,'queued');
     n:=n+1;
   end loop;
   update operator_alerts set status=x.status,channels=x.channels from (
    select case when bool_or(state in ('queued','retryable')) then 'queued' when bool_and(state='provider_accepted') then 'provider_accepted'
      when bool_or(state='provider_accepted') then 'partial' when bool_or(state='unknown') then 'unknown' else 'failed' end status,string_agg(channel, ' ' order by channel) channels
    from (select distinct on(channel) channel,state from operator_alert_attempts where alert_id=a.id order by channel,attempt desc) latest
    having count(*)>0) x where operator_alerts.id=a.id;
 end loop;
 return n;
end $$;
create or replace view operator_status as
select
  (select jsonb_object_agg(cls, newest) from (select a.asset_class::text as cls, max(c.open_time) as newest from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final where a.is_active group by 1) x) as last_candle_by_market,
  (select max(requested_at) from pipeline_runs) as last_pipeline_call,
  (select max(finished_at) from pipeline_runs where outcome in ('success','partial_failure','zero_work')) as last_pipeline_success,
  (select count(*) from pipeline_requests where timed_out and requested_at > date_trunc('day', now())) as timeouts_today,
  (select count(*) from pipeline_runs where requested_at > date_trunc('day', now())) as pipeline_calls_today,
  (select count(*) from signals where not is_sample and published_at > date_trunc('day', now())) as signals_today,
  (select count(*) from signal_candidates where ai_status = 'pending' and published_signal_id is not null) as text_queue,
  (select round(100.0 * count(*) filter (where status = 'delivered') / nullif(count(*) filter (where status in ('delivered', 'failed', 'gave_up')), 0), 1) from push_deliveries where created_at > now() - interval '24 hours') as push_delivery_percent_24h,
  (select count(*) from ai_requests where at > date_trunc('day', now())) as gemini_requests_today,
  (select max(at) from backup_log where ok) as last_backup,
  coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') as circuit_breaker_tripped,
  (select case when reason like 'the pipeline failed or timed out %' then 'pipeline_failure' when reason like 'turned back on%' then 'reset' else 'breaker_event' end from circuit_events order by at desc limit 1) as last_breaker_reason,
  coalesce((select value from app_flags where key = 'publishing_paused'), 'false') as publishing_paused,
  (select count(*) from operator_alerts where status in ('pending','queued')) as alerts_waiting,
  (select max(at) from self_check_results) as last_self_check,
  (select ok from self_check_results order by at desc limit 1) as last_self_check_ok,
  pg_size_pretty(pg_database_size(current_database())) as database_size,
 r.id run_id,r.request_id,r.started_at,r.finished_at,r.observed_at,r.outcome,r.transport,coalesce(r.finished_at,case when r.outcome='running' then clock_timestamp() end)-r.started_at duration,r.stages,(select failures from pipeline_failure_streak) consecutive_failures,
 (select jsonb_object_agg(name,state) from pipeline_job_health) scheduled_jobs,
 (select jsonb_object_agg(state,n) from (select state,count(*) n from operator_alert_attempts where queued_at>now()-interval '1 day' group by state) counts) alert_attempts
from (values (1)) anchor(dummy) left join lateral (select * from pipeline_runs order by (outcome='running') desc,requested_at desc,id desc limit 1) r on true;
revoke all on operator_status from public,anon,authenticated;
-- Separate namespace permits the reporting login to operate without USAGE
-- on application schemas or their publicly executable routines.
create schema doon_reporting;
revoke all on schema doon_reporting from public,anon,authenticated;
create view doon_reporting.operator_status as select * from public.operator_status;
create view doon_reporting.operator_alert_channels as
 select distinct on (alert_id,channel) alert_id,channel,attempt,request_id,enqueue_outcome,queued_at,state
 from public.operator_alert_attempts order by alert_id,channel,attempt desc;
create view doon_reporting.ai_requests_per_day as select * from public.ai_requests_per_day;
create view doon_reporting.weekly_summary as select * from public.weekly_summary;
create view doon_reporting.pipeline_timeout_report as select * from public.pipeline_timeout_report;
revoke all on all tables in schema doon_reporting from public,anon,authenticated;
-- Role is provisioned outside migrations by an owner. Scratch migration owners cannot create roles.
do $$ begin if exists(select from pg_roles where rolname='doon_monitor') then
 grant usage on schema doon_reporting to doon_monitor;
 grant select on all tables in schema doon_reporting to doon_monitor;
end if; end $$;
-- Only labeled service requests are subject to this fence. Native cron remains independent.
-- Hold the run row for the write transaction so takeover cannot race an old optional-stage write.
create function guard_pipeline_write() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare run text:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-doon-run';
begin
 if run is not null then
   perform 1 from pipeline_runs where id=run::uuid and outcome='running' and lease_until>clock_timestamp() for share;
   if not found then raise exception 'pipeline lease unavailable'; end if;
 end if;
 return null;
end $$;
revoke all on function guard_pipeline_write() from public,anon,authenticated;
do $$ declare t text;
begin
 foreach t in array array['latest_prices','signal_candidates','signals','market_context','ai_requests','provider_calls','provider_alerts'] loop
   execute format('create trigger guard_pipeline_write before insert or update or delete on public.%I for each statement execute function guard_pipeline_write()',t);
 end loop;
end $$;
-- Erase historical untrusted text in place, without selecting or exporting it.
-- Keep the provider/validation distinction used for retry backoff.
create function safe_failure_history(history jsonb) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(jsonb_build_object('reason',case when item->>'reason' like 'provider: %'
 then case when item->>'reason'='provider: rate_limited' then 'provider: rate_limited' else 'provider: unavailable' end else 'validation_failed' end) order by ord),'[]'::jsonb)
 from jsonb_array_elements(case when jsonb_typeof(history)='array' then history else '[]'::jsonb end) with ordinality x(item,ord)
$$;
revoke all on function safe_failure_history(jsonb) from public,anon,authenticated;
create function sanitize_signal_diagnostics() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_table_name='signals' then
   new.close_text_failures:=safe_failure_history(new.close_text_failures);
   new.explanation_failures:=safe_failure_history(new.explanation_failures);
 else new.ai_failures:=safe_failure_history(new.ai_failures);
 end if;
 return new;
end $$;
revoke all on function sanitize_signal_diagnostics() from public,anon,authenticated;
create trigger sanitize_diagnostics before insert or update of close_text_failures,explanation_failures on signals
 for each row execute function sanitize_signal_diagnostics();
create trigger sanitize_diagnostics before insert or update of ai_failures on signal_candidates
 for each row execute function sanitize_signal_diagnostics();
update signal_candidates set ai_failures=ai_failures where ai_failures<>'[]';
update signals set explanation_failures=explanation_failures,close_text_failures=close_text_failures
 where explanation_failures<>'[]' or close_text_failures<>'[]';
create or replace function pause_provider(p_provider text,minutes int,reason text) returns void language sql security definer
set search_path=pg_catalog,public,pg_temp as $$
 update provider_limits set paused_until=now()+make_interval(mins=>minutes),paused_reason='provider_refused' where provider=p_provider
$$;
update provider_limits set paused_reason='provider_refused' where paused_reason is not null;
update ai_requests set model='configured' where model not in ('gemini-3.8-flash','gemini-flash-latest','gemini-3.1-flash-lite','configured');

-- The asynchronous worker needs its request payload until transmission. Restrict the
-- transient spool and remove correlated raw responses after extracting their outcome.
revoke all on net._http_response,net.http_request_queue from public,anon,authenticated;
delete from net._http_response r using pipeline_requests p where p.request_id=r.id and p.answered_at is not null;

create function sanitize_provider_alert() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if new.message is not null then
   new.message:=case when new.message ilike '%missing%' or new.message ilike '%not set%' then 'configuration_missing'
     when new.message ilike '%quota%' or new.message ilike '%rate-limit%' or new.message like '%429%' then 'rate_limited'
     else 'provider_unavailable' end;
 end if;
 return new;
end $$;
revoke all on function sanitize_provider_alert() from public,anon,authenticated;
create trigger sanitize_provider_alert before insert or update of message on provider_alerts
 for each row execute function sanitize_provider_alert();
update provider_alerts set message=message where message is not null;
