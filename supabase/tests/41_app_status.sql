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

-- test: check_egress_guard exists as a cron job and is invoker-only
do $$
begin
  assert exists (
    select from cron.job where jobname = 'egress-guard' and active and command = 'select check_egress_guard()'
  ), 'the original scheduler job still calls the guard';
  assert exists (
    select from pg_proc where oid = 'public.check_egress_guard()'::regprocedure
    and not prosecdef and has_function_privilege(proowner, oid, 'EXECUTE')
  ), 'the function is invoker-only and its owner can execute it';
end $$;

-- test: check_egress_guard with empty egress_ledger does not error
do $$
begin
  delete from egress_ledger;
  delete from operator_alerts where kind like 'egress%';
  perform public.check_egress_guard();
end $$;

-- test: check_egress_guard fires egress_80pct alert when usage reaches >=80%
do $$
begin
  delete from egress_ledger;
  delete from operator_alerts where kind like 'egress%';
  -- 2.5 GB against default 1.5 GB budget = 167% -> triggers the >=80% branch
  insert into egress_ledger(day, script, bytes) values (current_date, 'fixture', 2684354560);
  perform public.check_egress_guard();
  assert exists (
    select from operator_alerts where kind = 'egress_80pct'
  ), 'egress_80pct alert not raised at 167% of budget';
end $$;
