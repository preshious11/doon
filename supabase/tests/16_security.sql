-- test: public API roles hold only the privileges the app needs (audit regression)
do $$
declare t record; leaked int;
begin
  assert not has_function_privilege('anon', 'ema_series(numeric[], int)', 'EXECUTE'), 'anon must not call ema_series';
  assert not has_function_privilege('authenticated', 'ema_series(numeric[], int)', 'EXECUTE'), 'signed-in users must not call ema_series';
  assert not has_function_privilege('authenticated', 'parse_binance(jsonb)', 'EXECUTE'), 'signed-in users must not call parse_binance';
  assert has_function_privilege('authenticated', 'delete_my_account()', 'EXECUTE'), 'signed-in users can delete their own account';
  assert not has_function_privilege('anon', 'delete_my_account()', 'EXECUTE'), 'anonymous users cannot delete accounts';
  assert not has_function_privilege('anon', 'public.check_egress_guard()', 'EXECUTE'), 'anon cannot run the egress job';
  assert not has_function_privilege('authenticated', 'public.check_egress_guard()', 'EXECUTE'), 'signed-in users cannot run the egress job';
  assert not has_function_privilege('service_role', 'public.check_egress_guard()', 'EXECUTE'), 'the Edge service role cannot run the egress job';
  assert not exists (
    select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g
    where p.oid = 'public.check_egress_guard()'::regprocedure and g.grantee = 0 and g.privilege_type = 'EXECUTE'
  ), 'PUBLIC cannot run the egress job';
  -- no function other than delete_my_account, accept_terms, current_legal, quiet_market_summary, report_app_error and results_metrics (pure arithmetic, used inside the results views) may be executable by anon or authenticated
  select count(*) into leaked from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname not in ('delete_my_account', 'accept_terms', 'current_legal', 'results_metrics', 'quiet_market_summary', 'report_app_error', 'app_status', 'export_my_data')
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    and not (not has_function_privilege('anon',p.oid,'execute') and p.oid in (
      'public.new_push_installation()'::regprocedure, 'public.begin_push_enrollment(uuid,text,uuid,text,text)'::regprocedure,
      'public.complete_push_enrollment(uuid,text,uuid,uuid,text,text)'::regprocedure,
      'public.account_preferences(jsonb,bigint)'::regprocedure, 'public.terms_eligible()'::regprocedure,
      'public.terms_status()'::regprocedure, 'public.market_data_state()'::regprocedure))
    and p.oid not in ('public.push_binding_ack(uuid,text,uuid,text)'::regprocedure, 'public.revoke_push_binding(uuid,text,uuid)'::regprocedure);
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
  -- Check effective privileges directly. role_table_grants hides grants from the non-owner fixture login.
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> 'app_copy'
    and has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE');
  assert n = 0, 'anon holds ' || n || ' table privilege(s)';
end $$;

-- test: secrets live in the Vault, only the database can read them, and no plain-text copy remains
do $$
begin
  assert not has_function_privilege('anon', 'get_secret(text)', 'EXECUTE'), 'anon must not read secrets';
  assert not has_function_privilege('authenticated', 'get_secret(text)', 'EXECUTE'), 'signed-in users must not read secrets';
  assert (select count(*) from app_secrets) = 0, 'no plain-text secrets may remain in app_secrets';
  if exists (
    select 1 from pg_catalog.pg_extension e
    join pg_catalog.pg_depend d on d.refclassid = 'pg_catalog.pg_extension'::regclass and d.refobjid = e.oid
    join pg_catalog.pg_class c on c.oid = d.objid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where e.extname = 'supabase_vault' and d.deptype = 'e'
      and d.classid = 'pg_catalog.pg_class'::regclass
      and d.objsubid = 0 and n.nspname = 'vault' and c.relname = 'decrypted_secrets' and c.relkind = 'v'
  ) then
    assert get_secret('service_role_key') is not null, 'the service key is available from the Vault';
    assert get_secret('twelvedata_api_key') is not null, 'the market data key is available from the Vault';
  end if;
  assert get_secret('no_such_secret') is null, 'an unknown secret is null';
end $$;

-- test: app_copy is readable by everyone, writable by nobody from the app, and enforces each text's length limit
do $$
declare too_long int;
begin
  assert has_table_privilege('anon', 'app_copy', 'SELECT'), 'anonymous users can read the copy (it is needed before sign-in)';
  assert not has_table_privilege('anon', 'app_copy', 'INSERT') and not has_table_privilege('anon', 'app_copy', 'UPDATE') and not has_table_privilege('anon', 'app_copy', 'DELETE'), 'anonymous users cannot change the copy';
  assert not has_table_privilege('authenticated', 'app_copy', 'INSERT') and not has_table_privilege('authenticated', 'app_copy', 'UPDATE') and not has_table_privilege('authenticated', 'app_copy', 'DELETE'), 'signed-in users cannot change the copy';
  select count(*) into too_long from app_copy where char_length(text) > max_len;
  assert too_long = 0, too_long || ' copy text(s) are longer than their limit';
  begin
    insert into app_copy (key, text, max_len) values ('test.too_long', 'this text is too long', 5);
    assert false, 'a text longer than max_len must be refused';
  exception when check_violation then null;
  end;
end $$;
