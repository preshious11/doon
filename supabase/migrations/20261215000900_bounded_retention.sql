-- Forward-only housekeeping for the existing retention windows.
create schema doon_retention;
revoke all on schema doon_retention from public, anon, authenticated, service_role;

create table doon_retention.scheduled_run (
  singleton boolean primary key default true check (singleton),
  run_id uuid,
  outcome text not null check (outcome in ('awaiting_first_run', 'running', 'success', 'zero_work', 'partial', 'saturated', 'failed')),
  started_at timestamptz,
  deadline timestamptz,
  completed_at timestamptz,
  last_complete_at timestamptz,
  counts jsonb not null default '{}',
  skipped integer not null default 0,
  saturated boolean not null default false,
  batch_count integer not null default 0,
  max_batch_ms numeric not null default 0,
  max_challenge_lock_ms numeric not null default 0,
  failure_sqlstate text
);
insert into doon_retention.scheduled_run(outcome) values ('awaiting_first_run');
alter table doon_retention.scheduled_run enable row level security;

alter table public.ingest_requests
  add column missing_since timestamptz,
  add column unknown_at timestamptz,
  add constraint ingest_request_observation check
    (unknown_at is null or (missing_since is not null and unknown_at >= missing_since + interval '15 seconds'));
alter table public.news_requests
  add column missing_since timestamptz,
  add column unknown_at timestamptz,
  add constraint news_request_observation check
    (unknown_at is null or (missing_since is not null and unknown_at >= missing_since + interval '15 seconds'));

create index provider_calls_retention on public.provider_calls(called_at, id);
create index rule_runs_retention on public.rule_runs(ran_at, asset_id, timeframe, candle_open_time);
create index news_requests_retention on public.news_requests(sent_at, request_id);
create index pipeline_requests_answered_retention on public.pipeline_requests(answered_at, request_id)
  where answered_at is not null;

create function doon_retention.prune_ingest(fallback boolean, requested integer default 250) returns jsonb
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  cutoff constant timestamptz := clock_timestamp() - case when fallback then interval '14 days' else interval '2 days' end;
  batch_limit constant integer := least(250, greatest(0, requested));
  probe_started timestamptz;
  eligible integer;
  deleted integer := 0;
  observed integer;
  unknown_count integer;
  skipped integer := 0;
begin
  with candidates as materialized (
    select request_id from public.ingest_requests
    where sent_at < cutoff and done
    order by sent_at, request_id limit batch_limit
  ), locked as materialized (
    select t.request_id from public.ingest_requests t join candidates using (request_id)
    where t.done
    order by t.sent_at, t.request_id
    for update of t skip locked
  ), changed as (
    delete from public.ingest_requests t using locked b where t.request_id = b.request_id
    returning 1
  )
  select (select count(*) from candidates), count(*) into eligible, deleted from changed;
  skipped := eligible - deleted;

  -- Queue absence is evidence for monitoring only. Even after the second
  -- observation the reconciler can still consume an independently written response.
  probe_started := clock_timestamp();
  with candidates as materialized (
    select t.request_id from public.ingest_requests t
    where t.sent_at < cutoff and not t.done and t.unknown_at is null
      and (t.missing_since is null or t.missing_since <= probe_started - interval '15 seconds')
      and not exists (select 1 from net.http_request_queue q where q.id = t.request_id)
      and not exists (select 1 from net._http_response r where r.id = t.request_id)
    order by t.sent_at, t.request_id limit batch_limit
  ), locked as materialized (
    select t.request_id from public.ingest_requests t join candidates b using (request_id)
    where t.sent_at < cutoff and not t.done and t.unknown_at is null
      and (t.missing_since is null or t.missing_since <= probe_started - interval '15 seconds')
      and not exists (select 1 from net.http_request_queue q where q.id = t.request_id)
      and not exists (select 1 from net._http_response r where r.id = t.request_id)
    order by t.sent_at, t.request_id for update of t skip locked
  ), changed as (
    update public.ingest_requests t
    set missing_since = coalesce(t.missing_since, clock_timestamp()),
        unknown_at = case when t.missing_since is not null then clock_timestamp() end
    from locked b where t.request_id = b.request_id
    returning t.unknown_at
  )
  select (select count(*) from candidates), count(*), count(unknown_at)
  into eligible, observed, unknown_count from changed;

  -- Keep observation evidence on the request itself. Foreground workers do
  -- not touch shared scheduler status while holding provider or feed locks.
  return jsonb_build_object('deleted', deleted, 'missing_observed', observed - unknown_count,
    'remote_unknown', unknown_count, 'skipped', skipped + eligible - observed);
end $$;

create function doon_retention.prune_news() returns jsonb
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  cutoff constant timestamptz := clock_timestamp() - interval '1 hour';
  batch_limit constant integer := 250;
  probe_started timestamptz;
  eligible integer;
  deleted integer := 0;
  observed integer;
  unknown_count integer;
  skipped integer := 0;
begin
  -- Queue absence is evidence for monitoring only. Even after the second
  -- observation the reconciler can still consume an independently written response.
  probe_started := clock_timestamp();
  with candidates as materialized (
    select t.request_id from public.news_requests t
    where t.sent_at < cutoff and t.unknown_at is null
      and (t.missing_since is null or t.missing_since <= probe_started - interval '15 seconds')
      and not exists (select 1 from net.http_request_queue q where q.id = t.request_id)
      and not exists (select 1 from net._http_response r where r.id = t.request_id)
    order by t.sent_at, t.request_id limit batch_limit
  ), locked as materialized (
    select t.request_id from public.news_requests t join candidates b using (request_id)
    where t.sent_at < cutoff and t.unknown_at is null
      and (t.missing_since is null or t.missing_since <= probe_started - interval '15 seconds')
      and not exists (select 1 from net.http_request_queue q where q.id = t.request_id)
      and not exists (select 1 from net._http_response r where r.id = t.request_id)
    order by t.sent_at, t.request_id for update of t skip locked
  ), changed as (
    update public.news_requests t
    set missing_since = coalesce(t.missing_since, clock_timestamp()),
        unknown_at = case when t.missing_since is not null then clock_timestamp() end
    from locked b where t.request_id = b.request_id
    returning t.unknown_at
  )
  select (select count(*) from candidates), count(*), count(unknown_at)
  into eligible, observed, unknown_count from changed;

  -- Keep observation evidence on the request itself. Foreground workers do
  -- not touch shared scheduler status while holding provider or feed locks.
  return jsonb_build_object('deleted', deleted, 'missing_observed', observed - unknown_count,
    'remote_unknown', unknown_count, 'skipped', skipped + eligible - observed);
end $$;

create function doon_retention.prune_rules(fallback boolean, requested integer default 500) returns integer[]
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  cutoff constant timestamptz := statement_timestamp() - case when fallback then interval '14 days' else interval '7 days' end;
  eligible integer;
  deleted integer;
begin
  -- Serialize evaluation with deletion of its dedupe ledger. The newest eligible candle
  -- can remain the same through a market closure or data outage.
  if not pg_try_advisory_xact_lock(hashtext('doon.rule_runs')) then
    return array[0, 1];
  end if;
  with candidates as materialized (
    select asset_id, timeframe, candle_open_time from public.rule_runs t
    where t.ran_at < cutoff and t.candle_open_time is distinct from (
      select c.open_time from public.candles c join public.assets a on a.id = c.asset_id
      where c.asset_id = t.asset_id and c.timeframe = t.timeframe and c.is_final
        and not public.is_weekend_forex_bar(a.asset_class, c.timeframe, c.open_time)
      order by c.open_time desc limit 1
    )
    order by t.ran_at, t.asset_id, t.timeframe, t.candle_open_time
    limit least(500, greatest(0, requested))
  ), locked as materialized (
    select t.asset_id, t.timeframe, t.candle_open_time
    from public.rule_runs t join candidates b on t.asset_id = b.asset_id and t.timeframe = b.timeframe and t.candle_open_time = b.candle_open_time
    order by t.ran_at, t.asset_id, t.timeframe, t.candle_open_time
    for update of t skip locked
  ), changed as (
    delete from public.rule_runs t using locked b where t.asset_id = b.asset_id and t.timeframe = b.timeframe and t.candle_open_time = b.candle_open_time
    returning 1
  )
  select (select count(*) from candidates), count(*) into eligible, deleted from changed;
  return array[deleted, eligible - deleted];
end $$;

-- One allowlisted table per transaction. Two hundred challenge rows keep the
-- shared Expo ownership lock brief even when processing a saturated backlog.
create function doon_retention.nightly_batch(target text, requested integer) returns jsonb
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  as_of constant timestamptz := clock_timestamp();
  batch_limit constant integer := least(greatest(0, requested), case when target = 'push_challenges' then 200 else 1000 end);
  eligible integer;
  deleted integer;
  rules integer[];
  ownership_lock_started_at timestamptz;
begin
  case target
  when 'provider_calls' then
    with candidates as materialized (
      select id from public.provider_calls t where t.called_at < as_of - interval '14 days'
      order by t.called_at, t.id limit batch_limit
    ), locked as materialized (
      select t.id from public.provider_calls t join candidates using (id)
      order by t.called_at, t.id for update of t skip locked
    ), changed as (
      delete from public.provider_calls t using locked b where t.id = b.id
      returning 1
    )
    select (select count(*) from candidates), count(*) into eligible, deleted from changed;
  when 'job_run_details' then
    with candidates as materialized (
      select runid from cron.job_run_details t where t.start_time < as_of - interval '14 days' and t.status in ('succeeded', 'failed')
      order by t.start_time, t.runid limit batch_limit
    ), locked as materialized (
      select t.runid from cron.job_run_details t join candidates using (runid)
      order by t.start_time, t.runid for update of t skip locked
    ), changed as (
      delete from cron.job_run_details t using locked b where t.runid = b.runid
      returning 1
    )
    select (select count(*) from candidates), count(*) into eligible, deleted from changed;
  when 'push_challenges' then
    ownership_lock_started_at := clock_timestamp();
    if not pg_try_advisory_xact_lock(hashtext('doon.expo.send')) then
      return jsonb_build_object('deleted', 0, 'skipped', 1);
    end if;
    with candidates as materialized (
      select id from public.push_challenges t where t.created_at < as_of - interval '1 day' and t.deadline <= as_of
      order by t.created_at, t.id limit batch_limit
    ), locked as materialized (
      select t.id from public.push_challenges t join candidates using (id)
      order by t.created_at, t.id for update of t skip locked
    ), changed as (
      delete from public.push_challenges t using locked b where t.id = b.id
      returning 1
    )
    select (select count(*) from candidates), count(*) into eligible, deleted from changed;
  when 'ingest_requests' then
    return doon_retention.prune_ingest(true, batch_limit);
  when 'rule_runs' then
    rules := doon_retention.prune_rules(true, batch_limit);
    return jsonb_build_object('deleted', rules[1], 'skipped', rules[2]);
  end case;
  return jsonb_build_object('deleted', deleted, 'skipped', eligible - deleted,
    'ownership_lock_started_at', ownership_lock_started_at);
end $$;

-- Keep the privileged legacy interface for one maintenance pass. The scheduled
-- job uses the procedure below. The entire legacy pass is capped at 1,000 rows.
create or replace function public.prune_logs() returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
set lock_timeout = '1s' as $$
declare
  target text;
  batch jsonb;
  counts jsonb := '{}';
  skipped integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('doon.prune_logs')) then
    return jsonb_build_object('deleted', 0, 'skipped', 1, 'outcome', 'lock_contention');
  end if;
  foreach target in array array['provider_calls','job_run_details','ingest_requests','rule_runs','push_challenges'] loop
    batch := doon_retention.nightly_batch(target, 200);
    counts := counts || jsonb_build_object(target, (batch ->> 'deleted')::integer);
    skipped := skipped + (batch ->> 'skipped')::integer;
  end loop;
  return counts || jsonb_build_object('skipped', skipped, 'outcome',
    case when skipped > 0 then 'lock_contention'
         when counts = '{"provider_calls":0,"job_run_details":0,"ingest_requests":0,"rule_runs":0,"push_challenges":0}'
           then 'zero_work' else 'success' end);
end $$;
revoke all on function public.prune_logs() from public, anon, authenticated, service_role;

-- pg_cron must submit this as one top-level CALL. An invoker procedure with no
-- SET clause can commit; each subtransaction below ends before its outer COMMIT.
create procedure doon_retention.run_nightly()
language plpgsql security invoker as $$
declare
  run_token uuid := pg_catalog.gen_random_uuid();
  started timestamptz := pg_catalog.clock_timestamp();
  stop_at timestamptz := started + interval '90 seconds';
  budgets constant jsonb := '{"provider_calls":80000,"job_run_details":25000,"ingest_requests":250,"rule_runs":500,"push_challenges":45000}';
  targets constant text[] := array['provider_calls','job_run_details','ingest_requests','rule_runs','push_challenges'];
  finished text[] := '{}';
  totals jsonb := '{}';
  result jsonb;
  target text;
  allowance integer;
  batch_size integer;
  deleted integer;
  batch_skipped integer;
  prior_deleted integer;
  total_deleted integer := 0;
  partial boolean := false;
  hit_cap boolean := false;
  failure text;
  batch_start timestamptz;
  batch_end timestamptz;
  duration_ms numeric;
  max_ms numeric := 0;
  max_challenge_ms numeric := 0;
begin
  perform pg_catalog.set_config('lock_timeout', '1s', true);
  update doon_retention.scheduled_run
  set run_id = run_token, started_at = started, deadline = stop_at, completed_at = null,
      outcome = 'running', counts = '{}', skipped = 0, saturated = false,
      batch_count = 0, max_batch_ms = 0, max_challenge_lock_ms = 0, failure_sqlstate = null
  where singleton and (outcome <> 'running' or deadline <= started);
  if not found then
    raise exception using errcode = '55P03', message = 'Scheduled retention is already running';
  end if;
  commit;

  <<batches>>
  loop
    foreach target in array targets loop
      continue when target = any(finished);
      if pg_catalog.clock_timestamp() >= stop_at then
        partial := true;
        exit batches;
      end if;
      prior_deleted := coalesce((totals ->> target)::integer, 0);
      allowance := (budgets ->> target)::integer - prior_deleted;
      batch_size := least(allowance, case when target = 'push_challenges' then 200 else 1000 end);
      batch_start := pg_catalog.clock_timestamp();
      begin
        perform pg_catalog.set_config('lock_timeout', '1s', true);
        perform 1 from doon_retention.scheduled_run where singleton and run_id = run_token for update;
        if not found then
          raise exception using errcode = '55P03', message = 'Scheduled retention lease was replaced';
        end if;
        if pg_catalog.clock_timestamp() >= stop_at then
          partial := true;
          exit batches;
        end if;
        if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('doon.prune_logs')) then
          result := pg_catalog.jsonb_build_object('deleted', 0, 'skipped', 1);
        else
          result := doon_retention.nightly_batch(target, batch_size);
        end if;
        deleted := (result ->> 'deleted')::integer;
        batch_skipped := (result ->> 'skipped')::integer;
        totals := totals || pg_catalog.jsonb_build_object(target, prior_deleted + deleted);
        update doon_retention.scheduled_run
        set counts = totals, skipped = scheduled_run.skipped + batch_skipped,
            batch_count = batch_count + 1
        where singleton and run_id = run_token;
      exception when others then
        get stacked diagnostics failure = returned_sqlstate;
      end;
      exit batches when failure is not null;
      commit;

      batch_end := pg_catalog.clock_timestamp();
      duration_ms := extract(epoch from (batch_end - batch_start)) * 1000;
      max_ms := greatest(max_ms, duration_ms);
      if result ->> 'ownership_lock_started_at' is not null then
        max_challenge_ms := greatest(max_challenge_ms,
          extract(epoch from (batch_end - (result ->> 'ownership_lock_started_at')::timestamptz)) * 1000);
      end if;
      total_deleted := total_deleted + deleted;
      partial := partial or batch_skipped > 0;
      hit_cap := hit_cap or deleted = allowance;
      if batch_skipped > 0 or deleted < batch_size or deleted = allowance then
        finished := pg_catalog.array_append(finished, target);
      end if;
    end loop;
    exit when pg_catalog.cardinality(finished) = pg_catalog.cardinality(targets);
  end loop;

  perform pg_catalog.set_config('lock_timeout', '1s', true);
  update doon_retention.scheduled_run
  set outcome = case when failure is not null then 'failed' when partial then 'partial'
                     when hit_cap then 'saturated' when total_deleted = 0 then 'zero_work'
                     else 'success' end,
      completed_at = pg_catalog.clock_timestamp(),
      last_complete_at = case when failure is null and not partial then pg_catalog.clock_timestamp()
                              else last_complete_at end,
      saturated = hit_cap, max_batch_ms = max_ms,
      max_challenge_lock_ms = max_challenge_ms, failure_sqlstate = failure
  where singleton and run_id = run_token;
  if not found then failure := coalesce(failure, '55P03'); end if;
  commit;
  if failure is not null then
    raise exception using errcode = failure, message = 'Scheduled retention batch failed';
  end if;
end $$;
revoke all on procedure doon_retention.run_nightly() from public, anon, authenticated, service_role;

-- Change only the existing job command. Keep its role, cadence, timezone and
-- enabled state. Both current pg_cron modes execute a single command at top level.
do $job$
declare existing_job bigint;
begin
  select jobid into existing_job from cron.job
  where jobname = 'prune-logs' and btrim(command) = 'select prune_logs()';
  if not found then raise exception 'The existing prune-logs job must be visible to the migration owner'; end if;
  if to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is not null then
    perform cron.alter_job(existing_job, command := 'call doon_retention.run_nightly()');
  else
    -- The disposable replay supplies a table stand-in instead of pg_cron.
    update cron.job set command = 'call doon_retention.run_nightly()' where jobid = existing_job;
  end if;
end $job$;

create table doon_retention.monitor_start (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null
);
insert into doon_retention.monitor_start(started_at) values (clock_timestamp());
alter table doon_retention.monitor_start enable row level security;

create view doon_retention.health as
with schedule_clock as (
  select current_timestamp at time zone coalesce(nullif(current_setting('cron.timezone', true), ''), 'GMT') as local_now
), expected as (
  select ((local_now::date + time '03:25') -
          case when local_now::time < time '04:25' then interval '1 day' else interval '0' end)
         at time zone coalesce(nullif(current_setting('cron.timezone', true), ''), 'GMT') as due
  from schedule_clock
)
select case
         when j.jobid is null then 'missing'
         when not j.active or current_setting('cron.launch_active_jobs', true) = 'off' then 'disabled'
         when last_run.status = 'failed' or batch.outcome = 'failed'
           or (batch.outcome = 'running' and batch.deadline <= current_timestamp) then 'failed'
         when e.due >= init.started_at and (
           coalesce(last_run.start_time, '-infinity'::timestamptz) < e.due or
           coalesce(batch.last_complete_at, '-infinity'::timestamptz) < e.due
         ) then 'overdue'
         else coalesce(batch.outcome, 'awaiting_first_run')
       end as state,
       batch.completed_at, batch.last_complete_at, last_run.start_time as last_scheduled_at,
       batch.counts, batch.skipped, batch.saturated, batch.max_batch_ms, batch.max_challenge_lock_ms
from expected e
cross join doon_retention.monitor_start init
left join cron.job j on j.jobname = 'prune-logs'
left join lateral (
  select r.status, r.start_time from cron.job_run_details r
  where r.jobid = j.jobid and r.status in ('succeeded', 'failed')
  order by r.start_time desc nulls last, r.runid desc limit 1
) last_run on true
cross join doon_retention.scheduled_run batch;

-- Preserve the RPC signature for older app versions. Unknown legacy messages
-- become a fixed code; only enumerated values reach the table.
create or replace function public.report_app_error(
  p_message text, p_stack text default null, p_screen text default null,
  p_platform text default null, p_version text default null
) returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if nullif(btrim(p_message), '') is null or
     not pg_try_advisory_xact_lock(hashtext('doon.report_app_error')) then return; end if;
  if (select count(*) from public.app_errors where at > statement_timestamp() - interval '1 hour') >= 300 then
    return;
  end if;
  insert into public.app_errors(message, platform)
  values (case when p_message in ('js_fatal', 'js_uncaught') then p_message else 'legacy_error' end,
          case when p_platform in ('android', 'ios', 'web') then p_platform end);
end $$;
revoke all on function public.report_app_error(text, text, text, text, text) from public, service_role;
grant execute on function public.report_app_error(text, text, text, text, text) to anon, authenticated;

create function doon_retention.check_schedule() returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if exists (select 1 from doon_retention.health where state in ('missing', 'disabled', 'failed', 'overdue', 'partial', 'saturated')) then
    perform public.raise_operator_alert('retention_cleanup', 'Scheduled log cleanup needs attention.',
      'warning', interval '1 hour');
  end if;
end $$;

-- Keep existing worker implementations and grants. Each edit is guarded against a
-- changed definition, and this migration-only helper is removed before commit.
create function doon_retention.patch_definition(target regprocedure, before text, after text)
returns void language plpgsql set search_path = pg_catalog, pg_temp as $$
declare definition text := pg_get_functiondef(target);
begin
  if strpos(definition, before) = 0 or
     strpos(substr(definition, strpos(definition, before) + length(before)), before) > 0 then
    raise exception 'Unexpected definition for %', target;
  end if;
  execute replace(definition, before, after);
end $$;

select doon_retention.patch_definition('public.begin_push_enrollment(uuid,text,uuid,text,text)',
  $old$  delete from push_challenges where created_at<now()-interval '1 day';$old$,
  $new$  -- The scheduled retention job removes expired challenges.$new$);

select doon_retention.patch_definition('public.ingest_candles()',
  $old$    where not r.done
  loop$old$,
  $new$    where not r.done
    for update of r skip locked
  loop$new$);
select doon_retention.patch_definition('public.ingest_candles()',
  $old$  delete from ingest_requests where sent_at < now() - interval '2 days';$old$,
  $new$  perform doon_retention.prune_ingest(false);$new$);

select doon_retention.patch_definition('public.fetch_news()',
  $old$  delete from news_requests where sent_at < now() - interval '1 hour';$old$,
  $new$  perform doon_retention.prune_news();$new$);
select doon_retention.patch_definition('public.store_news()',
  $old$    from news_requests r join net._http_response h on h.id = r.request_id
  loop$old$,
  $new$    from news_requests r join net._http_response h on h.id = r.request_id
    for update of r skip locked
  loop$new$);

-- This legacy worker is unscheduled. Leave unresolved trackers available for
-- manual reconciliation and retain the existing provider cutoff if called.
select doon_retention.patch_definition('public.refresh_quotes()',
  $old$  delete from quote_requests where sent_at < now() - interval '10 minutes';
  delete from provider_calls where called_at < now() - interval '3 days';$old$,
  $new$  with batch as (
    select id from public.provider_calls
    where called_at < statement_timestamp() - interval '3 days'
    order by called_at, id limit 500 for update skip locked
  )
  delete from public.provider_calls t using batch b where t.id = b.id;$new$);

select doon_retention.patch_definition('public.collect_candidates()',
  $old$begin
  select id into src$old$,
  $new$begin
  if not pg_try_advisory_xact_lock(hashtext('doon.rule_runs')) then return 0; end if;
  select id into src$new$);
select doon_retention.patch_definition('public.collect_candidates()',
  $old$  delete from rule_runs where ran_at < now() - interval '7 days';$old$,
  $new$  perform doon_retention.prune_rules(false);$new$);

-- A missing transport response is a diagnostic, not proof that a request is complete.
-- Keep the existing execution outcomes and drain ready transport work in bounded batches.
create or replace function public.reconcile_pipeline_requests() returns integer
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  as_of timestamptz := clock_timestamp();
  n integer;
begin
  with ready as materialized (
    select p.request_id, r.status_code, coalesce(r.timed_out, false) as timed_out,
           case when r.error_msg is not null then 'transport_error' end as error_msg
    from public.pipeline_requests p join net._http_response r on r.id = p.request_id
    where p.answered_at is null or p.error_msg = 'missing_response'
    order by p.requested_at, p.request_id limit 500 for update of p skip locked
  ), consumed as (
    update public.pipeline_requests p
    set status_code = r.status_code, timed_out = r.timed_out, error_msg = r.error_msg, answered_at = as_of
    from ready r where p.request_id = r.request_id
    returning p.request_id
  )
  delete from net._http_response r using consumed c where r.id = c.request_id;
  get diagnostics n = row_count;

  -- Request evidence survives a locked run row and is applied on the next pass.
  with ready as materialized (
    select r.id, p.answered_at, case when p.timed_out then 'timeout'
      when p.status_code is not null and p.error_msg is null then 'answered'
      else 'transport_failure' end as transport
    from public.pipeline_runs r join public.pipeline_requests p using (request_id)
    where r.transport in ('queued','missing_response') and p.answered_at is not null
      and p.error_msg is distinct from 'missing_response'
    order by p.answered_at, r.id limit 500 for update of r skip locked
  )
  update public.pipeline_runs r set observed_at = p.answered_at, transport = p.transport
  from ready p where r.id = p.id;

  with expired as materialized (
    select id from public.pipeline_runs
    where (requested_at < as_of - interval '2 minutes' and (transport = 'queued' or outcome = 'queued'))
       or (outcome = 'running' and lease_until <= as_of)
    order by requested_at, id limit 500 for update skip locked
  )
  update public.pipeline_runs r set
    transport = case when r.transport = 'queued' and r.requested_at < as_of - interval '2 minutes'
      then 'missing_response' else r.transport end,
    outcome = case when r.outcome = 'queued' and r.requested_at < as_of - interval '2 minutes' then 'did_not_start'
      when r.outcome = 'running' and r.lease_until <= as_of then 'lease_expired' else r.outcome end,
    observed_at = as_of
  from expired e where r.id = e.id;

  with missing as materialized (
    select p.request_id from public.pipeline_requests p
    where p.answered_at is null and p.requested_at < as_of - interval '2 minutes'
      and not exists (select from net._http_response r where r.id = p.request_id)
    order by p.requested_at, p.request_id limit 500 for update of p skip locked
  )
  update public.pipeline_requests p set error_msg = 'missing_response', answered_at = as_of
  from missing m where p.request_id = m.request_id;

  with recent as materialized (
    select request_id from public.pipeline_requests where answered_at is not null
    order by requested_at desc, request_id desc
    limit greatest(6, coalesce(public.vet_setting('breaker_failures_in_row', null), 6)::integer)
  ), batch as materialized (
    select p.request_id from public.pipeline_requests p
    where p.answered_at < as_of - interval '30 days' and p.requested_at < as_of - interval '30 days'
      and p.error_msg is distinct from 'missing_response'
      and not exists (select from recent r where r.request_id = p.request_id)
      and not exists (select from public.pipeline_runs r where r.request_id = p.request_id
        and (r.transport in ('queued','missing_response') or r.outcome in ('queued','running')))
    order by p.answered_at, p.request_id limit 500 for update of p skip locked
  )
  delete from public.pipeline_requests p using batch b where p.request_id = b.request_id;

  with recent as materialized (
    select id from public.pipeline_runs where outcome not in ('skipped_overlap','queued','running')
    order by requested_at desc, id desc
    limit greatest(6, coalesce(public.vet_setting('breaker_failures_in_row', null), 6)::integer)
  ), batch as materialized (
    select r.id from public.pipeline_runs r
    where coalesce(r.finished_at, r.observed_at) < as_of - interval '30 days'
      and r.outcome not in ('queued','running') and r.transport not in ('queued','missing_response')
      and not exists (select from recent a where a.id = r.id)
    order by r.requested_at, r.id limit 500 for update of r skip locked
  )
  delete from public.pipeline_runs r using batch b where r.id = b.id;
  return n;
end $$;

-- Both main and DOON-105 call circuit_check() from the existing operator-checks
-- job. Run the independent cleanup check even when the breaker is already open.
select doon_retention.patch_definition('public.circuit_check()',
  $old$begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped')$old$,
  $new$begin
  perform doon_retention.check_schedule();
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped')$new$);

drop function doon_retention.patch_definition(regprocedure, text, text);
revoke all on all functions in schema doon_retention from public, anon, authenticated, service_role;
revoke all on all tables in schema doon_retention from public, anon, authenticated, service_role;
