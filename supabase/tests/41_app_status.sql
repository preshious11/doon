-- test: app_status shows the maintenance switch and minimum version to the signed-out app, and nothing else
do $$
declare j jsonb;
begin
  update app_flags set value = 'false' where key = 'maintenance_mode';
  update app_flags set value = '1.2.0' where key = 'min_app_version';
  j := app_status();
  assert (j ->> 'maintenance') = 'false' and (j ->> 'min_version') = '1.2.0', 'defaults read back';
  update app_flags set value = 'true' where key = 'maintenance_mode';
  assert (app_status() ->> 'maintenance') = 'true', 'switch on shows maintenance';
  assert (select count(*) from jsonb_object_keys(app_status())) = 2, 'only two values leave the database';
  assert has_function_privilege('anon', 'app_status()', 'EXECUTE'), 'the signed-out app can ask';
end $$;

-- test: the scheduler egress check raises warning and critical alerts only at their configured thresholds
do $$
begin
  assert exists (
    select from cron.job where jobname = 'egress-guard' and active and command = 'select check_egress_guard()'
  ), 'the original scheduler job still calls the guard';
  assert exists (
    select from pg_proc where oid = 'public.check_egress_guard()'::regprocedure
    and not prosecdef and has_function_privilege(proowner, oid, 'EXECUTE')
  ), 'the function is invoker-only and its owner can execute it';

  -- Seed a 5 GB budget so thresholds sit at 3 GB (60%) and 4 GB (80%).
  insert into app_flags(key, value) values ('egress_monthly_budget_gb', '5.0')
    on conflict (key) do update set value = excluded.value;

  -- Seed the ledger with 2.5 GB (50% of budget — below warning threshold).
  delete from operator_alerts where kind in ('egress_60pct', 'egress_80pct');
  delete from egress_ledger;
  insert into egress_ledger(day, script, bytes) values (current_date, 'fixture', 2684354560);
  perform public.check_egress_guard();
  assert not exists (select from operator_alerts where kind in ('egress_60pct', 'egress_80pct'));

  -- Raise to exactly 3 GB (60% of budget) — warning threshold.
  update egress_ledger set bytes = 3221225472;
  perform public.check_egress_guard();
  perform public.check_egress_guard();
  assert (select count(*) from operator_alerts where kind = 'egress_60pct') = 1, 'repeat notices are suppressed';
  assert exists (select from operator_alerts where kind = 'egress_60pct' and severity = 'warning' and text like '%3.00 GB%');
  assert not exists (select from operator_alerts where kind = 'egress_80pct');

  -- Raise to exactly 4 GB (80% of budget) — critical threshold.
  update egress_ledger set bytes = 4294967296;
  perform public.check_egress_guard();
  assert exists (select from operator_alerts where kind = 'egress_80pct' and severity = 'critical' and text like '%4.00 GB%');
end $$;
