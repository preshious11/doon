-- test: the clean-up follows retention_config, deletes only old log rows, logs each run, and never touches signals
do $$
declare r jsonb; before_signals int; before_events int; p text := (select provider from provider_limits limit 1);
begin
  select count(*) into before_signals from signals;
  select count(*) into before_events from signal_events;
  insert into provider_calls (provider, credits, called_at) values (p, 0, now() - interval '8 days'), (p, 0, now() - interval '3 days');
  r := run_retention(false);
  assert (r ->> 'provider_calls')::int >= 1, 'a provider call older than 7 days is removed';
  assert exists (select 1 from provider_calls where called_at between now() - interval '3 days 1 minute' and now() - interval '2 days'), 'a 3-day-old call is kept at the normal window';
  r := run_retention(true);
  assert not exists (select 1 from provider_calls where called_at < now() - interval '2 days 1 minute'), 'the emergency window (2 days) removes it';
  update retention_config set keep = 30 where key = 'provider_calls';
  assert retention_keep('provider_calls') = 30, 'windows change without a deploy';
  assert (select count(*) from retention_runs) >= 2, 'each run is logged';
  assert (select count(*) from signals) = before_signals and (select count(*) from signal_events) = before_events, 'track record untouched';
  assert not has_function_privilege('authenticated', 'run_retention(boolean)', 'EXECUTE'), 'the app cannot run it';
  assert exists (select 1 from cron.job where jobname = 'database-size-check'), 'size check scheduled';
end $$;

-- test: the run log keeps at most 500 rows
do $$
begin
  insert into retention_runs (deleted, duration_ms) select '{}'::jsonb, 0 from generate_series(1, 520);
  perform run_retention(false);
  assert (select count(*) from retention_runs) <= 500, 'capped at 500';
end $$;

-- test: the size check warns at 70% and runs the emergency clean-up at 85%
do $$
declare mb int := (pg_database_size(current_database()) / 1048576)::int; before int;
begin
  delete from operator_alerts where kind = 'database_size';
  update retention_config set keep = greatest(1, mb * 100 / 75) where key = 'db_limit_mb';
  perform check_database_size();
  assert exists (select 1 from operator_alerts where kind = 'database_size' and severity = 'warning'), 'warns above 70%';
  delete from operator_alerts where kind = 'database_size';
  select count(*) into before from retention_runs where emergency;
  update retention_config set keep = greatest(1, mb * 100 / 95) where key = 'db_limit_mb';
  perform check_database_size();
  assert exists (select 1 from operator_alerts where kind = 'database_size' and severity = 'critical'), 'urgent alert above 85%';
  assert (select count(*) from retention_runs where emergency) > before, 'emergency clean-up ran';
  update retention_config set keep = 500 where key = 'db_limit_mb';
end $$;
