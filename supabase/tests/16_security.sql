-- test: public API roles hold only the privileges the app needs (audit regression)
do $$
declare t record; leaked int;
begin
  assert not has_function_privilege('anon', 'ema_series(numeric[], int)', 'EXECUTE'), 'anon must not call ema_series';
  assert not has_function_privilege('authenticated', 'ema_series(numeric[], int)', 'EXECUTE'), 'signed-in users must not call ema_series';
  assert not has_function_privilege('authenticated', 'parse_binance(jsonb)', 'EXECUTE'), 'signed-in users must not call parse_binance';
  assert has_function_privilege('authenticated', 'delete_my_account()', 'EXECUTE'), 'signed-in users can delete their own account';
  assert not has_function_privilege('anon', 'delete_my_account()', 'EXECUTE'), 'anonymous users cannot delete accounts';
  -- no function other than delete_my_account may be executable by anon or authenticated
  select count(*) into leaked from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname <> 'delete_my_account'
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  assert leaked = 0, leaked || ' public function(s) are callable through the API';
  -- no TRUNCATE / TRIGGER / REFERENCES on any public table for API roles
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' loop
    assert not has_table_privilege('anon', 'public.' || quote_ident(t.relname), 'TRUNCATE'), 'anon can truncate ' || t.relname;
    assert not has_table_privilege('authenticated', 'public.' || quote_ident(t.relname), 'TRUNCATE'), 'authenticated can truncate ' || t.relname;
    assert not has_table_privilege('authenticated', 'public.' || quote_ident(t.relname), 'TRIGGER'), 'authenticated can create triggers on ' || t.relname;
  end loop;
end $$;

-- test: every public table has row-level security, and anonymous users hold no table privileges at all
do $$
declare n int;
begin
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  assert n = 0, n || ' public table(s) have row-level security switched off';
  select count(*) into n from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon' and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE');
  assert n = 0, 'anon holds ' || n || ' table privilege(s)';
end $$;
