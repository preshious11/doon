-- Disk space on the free plan: every clean-up window now lives in retention_config (changeable without a deploy), deletes run in batches,
-- each run is logged, and a daily check warns at 70% of the database limit and runs an emergency clean-up at 85%.
-- Signals, their outcomes, events and anything else used for the track record are never touched here.

create table public.retention_config (
  key text primary key,
  keep integer not null check (keep > 0),
  emergency_keep integer not null check (emergency_keep > 0),
  unit text not null check (unit in ('days', 'bars', 'mb', 'percent')),
  note text
);
alter table public.retention_config enable row level security;
revoke all on public.retention_config from public, anon, authenticated;

insert into public.retention_config (key, keep, emergency_keep, unit, note) values
  ('cron_job_run_details', 3, 1, 'days', 'Log of every scheduled job run (cron.job_run_details).'),
  ('net_http_response', 3, 1, 'days', 'Raw replies to outgoing web calls (net._http_response). pg_net also clears these itself after 6 hours.'),
  ('provider_calls', 7, 2, 'days', 'One row per price-provider call; the daily credit budget needs at least the last day.'),
  ('ingest_requests', 2, 2, 'days', 'Price-fetch requests; ingest_candles also clears rows older than 2 days.'),
  ('rule_runs', 14, 5, 'days', 'Which candles the signal rules have already checked.'),
  ('candles_bars', 300, 260, 'bars', 'Candles kept per asset and timeframe. The signal rules read the newest 250, so never set this below 260.'),
  ('candles_bars_deep', 1500, 500, 'bars', 'Hourly candles kept for forex and spot commodities.'),
  ('db_limit_mb', 500, 500, 'mb', 'Database size limit of the plan.'),
  ('db_warn_percent', 70, 70, 'percent', 'Warn the owner at this share of the limit.'),
  ('db_emergency_percent', 85, 85, 'percent', 'Run the emergency clean-up (the emergency_keep windows) at this share of the limit.');

create table public.retention_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  emergency boolean not null default false,
  deleted jsonb not null,
  duration_ms integer not null
);
alter table public.retention_runs enable row level security;
revoke all on public.retention_runs from public, anon, authenticated;

create or replace function public.retention_keep(p_key text, p_emergency boolean default false) returns integer
language sql stable security definer set search_path = public as $$
  select case when p_emergency then emergency_keep else keep end from retention_config where key = p_key
$$;
revoke all on function public.retention_keep(text, boolean) from public, anon, authenticated;

-- Candles beyond the newest N per asset and timeframe. Same rule as before (300, and 1500 for forex and spot-commodity hourly), now from config.
create or replace function public.trim_old_candles() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare deleted_count int := 0; keep_bars int := greatest(260, coalesce(retention_keep('candles_bars'), 300));
  keep_deep int := greatest(260, coalesce(retention_keep('candles_bars_deep'), 1500));
begin
  with ranked as (
    select c.asset_id, c.timeframe, c.open_time,
           row_number() over (partition by c.asset_id, c.timeframe order by c.open_time desc) as rn,
           (c.timeframe = '1h' and (a.asset_class = 'forex' or (a.asset_class = 'commodity' and a.kind = 'spot'))) as deep
    from candles c join assets a on a.id = c.asset_id
  )
  delete from candles c using ranked r
  where c.asset_id = r.asset_id and c.timeframe = r.timeframe and c.open_time = r.open_time
    and r.rn > case when r.deep then keep_deep else keep_bars end;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end $$;
revoke all on function public.trim_old_candles() from public, anon, authenticated;

-- Deletes old log rows in batches of 5,000 so no statement holds many rows at once. Returns rows deleted per table.
create or replace function public.run_retention(p_emergency boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare started timestamptz := clock_timestamp(); result jsonb := '{}'::jsonb; n int; total int; cutoff timestamptz;
begin
  cutoff := now() - make_interval(days => retention_keep('cron_job_run_details', p_emergency)); total := 0;
  loop
    delete from cron.job_run_details where runid = any(array(select runid from cron.job_run_details where start_time < cutoff limit 5000));
    get diagnostics n = row_count; total := total + n; exit when n = 0;
  end loop;
  result := result || jsonb_build_object('job_run_details', total);

  cutoff := now() - make_interval(days => retention_keep('net_http_response', p_emergency)); total := 0;
  loop
    delete from net._http_response where id = any(array(select id from net._http_response where created < cutoff limit 5000));
    get diagnostics n = row_count; total := total + n; exit when n = 0;
  end loop;
  result := result || jsonb_build_object('http_response', total);

  cutoff := now() - make_interval(days => retention_keep('provider_calls', p_emergency)); total := 0;
  loop
    delete from provider_calls where id = any(array(select id from provider_calls where called_at < cutoff limit 5000));
    get diagnostics n = row_count; total := total + n; exit when n = 0;
  end loop;
  result := result || jsonb_build_object('provider_calls', total);

  cutoff := now() - make_interval(days => retention_keep('ingest_requests', p_emergency)); total := 0;
  loop
    delete from ingest_requests where request_id = any(array(select request_id from ingest_requests where sent_at < cutoff limit 5000));
    get diagnostics n = row_count; total := total + n; exit when n = 0;
  end loop;
  result := result || jsonb_build_object('ingest_requests', total);

  cutoff := now() - make_interval(days => retention_keep('rule_runs', p_emergency)); total := 0;
  loop
    delete from rule_runs where ctid = any(array(select ctid from rule_runs where ran_at < cutoff limit 5000));
    get diagnostics n = row_count; total := total + n; exit when n = 0;
  end loop;
  result := result || jsonb_build_object('rule_runs', total);

  insert into retention_runs (emergency, deleted, duration_ms)
  values (p_emergency, result, (extract(epoch from clock_timestamp() - started) * 1000)::int);
  delete from retention_runs where id < (select min(id) from (select id from retention_runs order by id desc limit 500) x);
  return result;
end $$;
revoke all on function public.run_retention(boolean) from public, anon, authenticated;

-- The existing nightly job (prune-logs, 03:25) now runs the configurable clean-up.
create or replace function public.prune_logs() returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select run_retention(false)
$$;
revoke all on function public.prune_logs() from public, anon, authenticated;

-- Daily: database size against the plan limit. Warns the owner at db_warn_percent; at db_emergency_percent runs the clean-up with the
-- emergency windows and sends an urgent alert. Returns the size in MB.
create or replace function public.check_database_size() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare mb int := (pg_database_size(current_database()) / 1048576)::int; lim int := coalesce(retention_keep('db_limit_mb'), 500);
  warn int := coalesce(retention_keep('db_warn_percent'), 70); emer int := coalesce(retention_keep('db_emergency_percent'), 85); pct int;
begin
  pct := (mb * 100 / lim)::int;
  if pct >= emer then
    perform run_retention(true);
    perform raise_operator_alert('database_size', 'The database is at ' || mb || ' MB, ' || pct || '% of the ' || lim || ' MB limit. The emergency clean-up has run with the shorter windows. Check retention_runs and the largest tables.', 'critical', interval '12 hours');
  elsif pct >= warn then
    perform raise_operator_alert('database_size', 'The database is at ' || mb || ' MB, ' || pct || '% of the ' || lim || ' MB limit. Nothing is deleted yet; the emergency clean-up starts at ' || emer || '%.', 'warning', interval '20 hours');
  end if;
  return mb;
end $$;
revoke all on function public.check_database_size() from public, anon, authenticated;

select cron.schedule('database-size-check', '40 3 * * *', 'select check_database_size()');
