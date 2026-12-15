-- Run as the migration owner in a disposable socket-only PostgreSQL 16+ database named doon_egress_acl.
begin;
do $$
begin
  assert current_database() = 'doon_egress_acl' and inet_server_addr() is null
    and current_setting('listen_addresses') = '';
  assert current_user = (select pg_get_userbyid(proowner) from pg_proc
                         where oid = 'public.check_egress_guard()'::regprocedure);
end $$;

create role doon_egress_unrelated nologin;
create role doon_egress_inherited nologin;
grant authenticated to doon_egress_inherited with inherit true;

-- Include an unrelated role to test PUBLIC and an inheriting role to test effective access.
do $$
declare caller text;
begin
  assert pg_has_role('doon_egress_inherited', 'authenticated', 'USAGE');
  foreach caller in array array['anon', 'authenticated', 'service_role', 'doon_egress_unrelated', 'doon_egress_inherited']
  loop
    assert not has_function_privilege(caller, 'public.check_egress_guard()', 'EXECUTE'), caller;
    perform set_config('role', caller, true);
    assert current_user = caller;
    begin
      perform public.check_egress_guard();
      raise exception 'egress check unexpectedly succeeded for %', caller;
    exception when insufficient_privilege then
      assert sqlstate = '42501' and sqlerrm = 'permission denied for function check_egress_guard', sqlerrm;
    end;
    reset role;
  end loop;
end $$;

insert into public.app_flags(key,value) values ('egress_gb_this_month','4.20')
  on conflict (key) do update set value = excluded.value;
delete from public.operator_alerts where kind = 'egress_80pct';
select public.check_egress_guard();
do $$ begin
  assert exists (select from public.operator_alerts
                 where kind = 'egress_80pct' and severity = 'critical' and text like '%4.20 GB%');
end $$;
rollback;
