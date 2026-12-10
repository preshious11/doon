-- The circuit breaker no longer trips on a one-minute burst of "job startup timeout" (the database was briefly too busy to start its jobs,
-- for example during a backup), it stays quiet while a database update is being applied, and it turns itself back on once the cause has cleared.

insert into app_flags (key, value, description)
select 'maintenance_until', '', 'Set while a database update is applied. Until this time, failed scheduled jobs do not trip the circuit breaker.'
where not exists (select 1 from app_flags where key = 'maintenance_until');

insert into vetting_settings (key, value, asset_class) select 'breaker_auto_reset_minutes', '15', null
where not exists (select 1 from vetting_settings where key = 'breaker_auto_reset_minutes' and asset_class is null);
insert into vetting_settings (key, value, asset_class) select 'breaker_auto_resets_per_day', '3', null
where not exists (select 1 from vetting_settings where key = 'breaker_auto_resets_per_day' and asset_class is null);
insert into vetting_settings (key, value, asset_class) select 'breaker_startup_timeout_minutes', '5', null
where not exists (select 1 from vetting_settings where key = 'breaker_startup_timeout_minutes' and asset_class is null);

create or replace function in_maintenance() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(value, '')::timestamptz > now() from app_flags where key = 'maintenance_until'), false)
$$;
revoke all on function in_maintenance() from public, anon, authenticated;

-- The reason the breaker should be tripped right now, or null. Changes nothing.
create or replace function circuit_reason() returns text
language plpgsql stable security definer set search_path = public, cron as $$
declare reason text; n int; lim int;
begin
  -- 1. The pipeline failed or timed out several times in a row.
  lim := coalesce(vet_setting('breaker_failures_in_row', null), 6);
  select count(*) into n from (select timed_out, status_code from pipeline_requests where answered_at is not null order by requested_at desc limit lim::int) x
    where coalesce(timed_out, false) or coalesce(status_code, 0) >= 400 or status_code is null;
  if n >= lim and (select count(*) from pipeline_requests where answered_at is not null) >= lim then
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

-- A reason the breaker may clear by itself once the cause is gone. Too many signals and price jumps can mean bad data, so those wait for the owner.
create or replace function circuit_reason_self_clears(p_reason text) returns boolean
language sql immutable as $$
  select coalesce(p_reason ilike '%scheduled database jobs%' or p_reason ilike '%pipeline failed or timed out%' or p_reason ilike '%candle is more than%', false)
$$;
revoke all on function circuit_reason_self_clears(text) from public, anon, authenticated;

create or replace function circuit_check() returns text
language plpgsql security definer set search_path = public, cron as $$
declare reason text; lim int; r record;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') = 'true' then return null; end if;

  -- A market whose newest candle is too old is a problem for that market only: a warning, never a trip.
  for r in select a.asset_class::text as cls, max(a.kind) as kind, max(c.open_time) as newest
           from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final
           where a.is_active group by a.asset_class loop
    lim := case when r.cls = 'crypto' then coalesce(vet_setting('breaker_crypto_candle_max_minutes', null), 180) else coalesce(vet_setting('breaker_other_candle_max_minutes', null), 300) end;
    if market_open_at(r.cls, r.kind, now()) and market_open_at(r.cls, r.kind, now() - make_interval(mins => lim::int + 60))
       and now() - r.newest > make_interval(mins => lim::int + 60) then
      perform raise_operator_alert('stale_candles_' || r.cls, 'The newest ' || r.cls || ' candle is more than ' || lim::int || ' minutes old while that market is open. Only ' || r.cls || ' signals are affected; other markets keep publishing.', 'warning', interval '6 hours');
    end if;
  end loop;

  reason := circuit_reason();
  if reason is not null then perform trip_circuit_breaker(reason); end if;
  return reason;
end $$;
revoke all on function circuit_check() from public, anon, authenticated;

create or replace function trip_circuit_breaker(p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update app_flags set value = 'true', updated_at = now() where key = 'circuit_breaker_tripped';
  insert into circuit_events (reason) values (p_reason);
  perform raise_operator_alert('circuit_breaker', 'The circuit breaker stopped all new publishing: ' || p_reason || '. ' ||
    case when circuit_reason_self_clears(p_reason)
      then 'It turns back on by itself once the problem has been gone for ' || coalesce(vet_setting('breaker_auto_reset_minutes', null), 15)::int || ' minutes.'
      else 'It stays stopped until you turn it back on.' end,
    'critical', interval '1 hour');
end $$;
revoke all on function trip_circuit_breaker(text) from public, anon, authenticated;

-- Turns the breaker back on publishing when it was tripped by a cause that clears by itself, that cause has been gone long enough,
-- and it has not already done this too often today. Returns what it did, or null.
create or replace function circuit_auto_recover() returns text
language plpgsql security definer set search_path = public, cron as $$
declare last_trip record; wait_min int; max_per_day int; n int; still text;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') <> 'true' then return null; end if;
  select at, reason into last_trip from circuit_events where reason not ilike 'turned back on%' order by at desc limit 1;
  if last_trip is null or not circuit_reason_self_clears(last_trip.reason) then return null; end if;
  wait_min := coalesce(vet_setting('breaker_auto_reset_minutes', null), 15);
  if now() - last_trip.at < make_interval(mins => wait_min) then return null; end if;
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

select cron.schedule('circuit-auto-recover', '* * * * *', 'select circuit_auto_recover()');
