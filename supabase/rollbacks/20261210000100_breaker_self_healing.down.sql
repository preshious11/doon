select cron.unschedule('circuit-auto-recover');
create or replace function circuit_check() returns text
language plpgsql security definer set search_path = public, cron as $$
declare reason text; n int; lim int; r record;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') = 'true' then return null; end if;

  -- 1. A market whose newest candle is too old is a problem for THAT market only. It never stops the other markets.
  --    publish_gate already refuses any signal whose own candle is stale, so here it only raises a warning. It counts only once the market has
  --    been open for the limit plus an hour, because the first candle of a session is not final until the first hour has passed.
  for r in select a.asset_class::text as cls, max(a.kind) as kind, max(c.open_time) as newest
           from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final
           where a.is_active group by a.asset_class loop
    lim := case when r.cls = 'crypto' then coalesce(vet_setting('breaker_crypto_candle_max_minutes', null), 180) else coalesce(vet_setting('breaker_other_candle_max_minutes', null), 300) end;
    if market_open_at(r.cls, r.kind, now()) and market_open_at(r.cls, r.kind, now() - make_interval(mins => lim::int + 60))
       and now() - r.newest > make_interval(mins => lim::int + 60) then
      perform raise_operator_alert('stale_candles_' || r.cls, 'The newest ' || r.cls || ' candle is more than ' || lim::int || ' minutes old while that market is open. Only ' || r.cls || ' signals are affected; other markets keep publishing.', 'warning', interval '6 hours');
    end if;
  end loop;

  -- 2. The pipeline failed or timed out several times in a row.
  if reason is null then
    lim := coalesce(vet_setting('breaker_failures_in_row', null), 6);
    select count(*) into n from (select timed_out, status_code from pipeline_requests where answered_at is not null order by requested_at desc limit lim::int) x
      where coalesce(timed_out, false) or coalesce(status_code, 0) >= 400 or status_code is null;
    if n >= lim and (select count(*) from pipeline_requests where answered_at is not null) >= lim then reason := 'the pipeline failed or timed out ' || lim::int || ' times in a row'; end if;
  end if;

  -- 3. Too many signals published in the last hour (history: at most 4 an hour).
  if reason is null then
    lim := coalesce(vet_setting('breaker_max_published_per_hour', null), 8);
    select count(*) into n from signals where not is_sample and published_at > now() - interval '1 hour';
    if n > lim then reason := n || ' signals were published in one hour (limit ' || lim::int || ')'; end if;
  end if;

  -- 4. A price jump beyond the bad-tick limit on several assets at once.
  if reason is null then
    lim := coalesce(vet_setting('breaker_jump_assets', null), 5);
    select count(*) into n from (
      select c.asset_id from candles c where c.timeframe = '1h' and c.is_final and c.open_time > now() - interval '3 hours'
        and exists (select 1 from candles p where p.asset_id = c.asset_id and p.timeframe = '1h' and p.is_final and p.open_time = c.open_time - interval '1 hour'
                    and abs(c.close - p.close) / nullif(p.close, 0) * 100 > coalesce(vet_setting('breaker_jump_percent', null), 20))
      group by c.asset_id) j;
    if n >= lim then reason := n || ' assets jumped more than ' || coalesce(vet_setting('breaker_jump_percent', null), 20)::int || ' percent in one candle'; end if;
  end if;

  -- 5. The database reports errors: scheduled jobs failing.
  if reason is null then
    lim := coalesce(vet_setting('breaker_db_errors', null), 5);
    select count(*) into n from cron.job_run_details where status = 'failed' and start_time > now() - interval '15 minutes';
    if n >= lim then reason := n || ' scheduled database jobs failed in 15 minutes'; end if;
  end if;

  if reason is not null then perform trip_circuit_breaker(reason); end if;
  return reason;
end $$;
revoke all on function circuit_check() from public, anon, authenticated;
create or replace function trip_circuit_breaker(p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update app_flags set value = 'true', updated_at = now() where key = 'circuit_breaker_tripped';
  insert into circuit_events (reason) values (p_reason);
  perform raise_operator_alert('circuit_breaker', 'The circuit breaker stopped all new publishing: ' || p_reason || '. It stays stopped until you turn it back on.', 'critical', interval '1 hour');
end $$;
revoke all on function trip_circuit_breaker(text) from public, anon, authenticated;
drop function if exists circuit_auto_recover();
drop function if exists circuit_reason_self_clears(text);
drop function if exists circuit_reason();
drop function if exists in_maintenance();
delete from app_flags where key = 'maintenance_until';
delete from vetting_settings where asset_class is null and key in ('breaker_auto_reset_minutes', 'breaker_auto_resets_per_day', 'breaker_startup_timeout_minutes');
