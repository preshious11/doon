-- Restores the earlier check.
create or replace function circuit_check() returns text
language plpgsql security definer set search_path = public, cron as $$
declare reason text; n int; lim int; r record;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') = 'true' then return null; end if;

  -- 1. The newest candle of a market is too old while that market is open.
  for r in select a.asset_class::text as cls, max(a.kind) as kind, max(c.open_time) as newest
           from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final
           where a.is_active group by a.asset_class loop
    lim := case when r.cls = 'crypto' then coalesce(vet_setting('breaker_crypto_candle_max_minutes', null), 180) else coalesce(vet_setting('breaker_other_candle_max_minutes', null), 300) end;
    if market_open_at(r.cls, r.kind, now()) and now() - r.newest > make_interval(mins => lim::int) then
      reason := 'the newest ' || r.cls || ' candle is more than ' || lim::int || ' minutes old'; exit;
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
