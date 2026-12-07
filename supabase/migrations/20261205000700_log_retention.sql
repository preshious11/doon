-- Release pass: logs that only matter for recent diagnosis are kept 14 days. Signals, results, events and the audit trail are never touched.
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
select cron.schedule('prune-logs', '25 3 * * *', 'select prune_logs()');
