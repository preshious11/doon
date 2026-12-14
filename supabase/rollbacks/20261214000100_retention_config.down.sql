select cron.unschedule('database-size-check');
drop function if exists public.check_database_size();
create or replace function public.prune_logs()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare a int; b int; c int; d int;
begin
  delete from provider_calls where called_at < now() - interval '14 days'; get diagnostics a = row_count;
  delete from ingest_requests where sent_at < now() - interval '14 days'; get diagnostics b = row_count;
  delete from rule_runs where ran_at < now() - interval '14 days'; get diagnostics c = row_count;
  delete from cron.job_run_details where start_time < now() - interval '14 days'; get diagnostics d = row_count;
  return jsonb_build_object('provider_calls', a, 'ingest_requests', b, 'rule_runs', c, 'job_run_details', d);
end $function$;
revoke all on function public.prune_logs() from public, anon, authenticated;
create or replace function public.trim_old_candles() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare deleted_count int := 0;
begin
  with ranked as (
    select c.asset_id, c.timeframe, c.open_time,
           row_number() over (partition by c.asset_id, c.timeframe order by c.open_time desc) as rn,
           (c.timeframe = '1h' and (a.asset_class = 'forex' or (a.asset_class = 'commodity' and a.kind = 'spot'))) as deep
    from candles c join assets a on a.id = c.asset_id
  )
  delete from candles c using ranked r
  where c.asset_id = r.asset_id and c.timeframe = r.timeframe and c.open_time = r.open_time
    and r.rn > case when r.deep then 1500 else 300 end;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end $$;
revoke all on function public.trim_old_candles() from public, anon, authenticated;
drop function if exists public.run_retention(boolean);
drop function if exists public.retention_keep(text, boolean);
drop table if exists public.retention_runs;
drop table if exists public.retention_config;
