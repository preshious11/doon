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
