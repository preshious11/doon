-- test: prune_logs removes old log rows only, keeps recent ones, and is not callable from the app
do $$
declare r jsonb; before_signals int; recent int;
begin
  select count(*) into before_signals from signals;
  insert into provider_calls (provider, credits, called_at) values ((select provider from provider_limits limit 1), 0, now() - interval '20 days'), ((select provider from provider_limits limit 1), 0, now() - interval '1 day');
  r := prune_logs();
  assert (r ->> 'provider_calls')::int >= 1, 'old provider call removed';
  select count(*) into recent from provider_calls where called_at > now() - interval '2 days';
  assert recent >= 1, 'recent provider call kept';
  assert (select count(*) from signals) = before_signals, 'signals untouched';
  assert not has_function_privilege('authenticated', 'prune_logs()', 'EXECUTE'), 'app cannot run it';
  assert exists (select 1 from cron.job where jobname = 'prune-logs'), 'scheduled';
end $$;
