-- test: terms acceptance is recorded only through accept_terms, only for the current version, and only for the signed-in person
do $$
declare u uuid := gen_random_uuid(); current_version text; got record; failure_context text;
begin
  select value into current_version from app_flags where key = 'terms_version';
  assert current_version is not null, 'a current terms version must be set';
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'terms@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  assert exists (select 1 from profiles where id = u), 'signup created the target profile';
  assert (select terms_version is null from profiles where id = u), 'a new person has accepted nothing';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    perform accept_terms('1999-01-01');
    assert false, 'an out-of-date version must be refused';
  exception when raise_exception then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'these terms are out of date; reload and try again'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?accept_terms[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected accept_terms to raise the denial';
  end;

  perform accept_terms(current_version);
  select terms_version, terms_accepted_at into got from profiles where id = u;
  assert got.terms_version = current_version and got.terms_accepted_at is not null, 'the accepted version and time are stored';

  assert not has_column_privilege(current_user, 'public.profiles', 'terms_version', 'UPDATE')
    and not has_column_privilege(current_user, 'public.profiles', 'terms_accepted_at', 'UPDATE'), 'acceptance columns lack UPDATE privileges';
  begin
    update profiles set terms_version = 'cheat' where id = u;
    assert false, 'people must not write the acceptance column directly';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  begin
    update profiles set terms_accepted_at = got.terms_accepted_at + interval '1 day' where id = u;
    assert false, 'people must not write the acceptance time directly';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  assert account_preferences('{"displayName":"Terms test"}',0)->>'status'='success',
    'the app can update its own preferences through the revision boundary';
  reset role;
  assert exists (select 1 from profiles where id = u and terms_version = got.terms_version
    and terms_accepted_at = got.terms_accepted_at), 'the accepted version and time are unchanged';
  assert not has_function_privilege('anon', 'accept_terms(text)', 'EXECUTE'), 'anonymous users cannot accept terms';
end $$;

-- test: a previously accepted terms version requires renewed acceptance
do $$
declare u uuid := gen_random_uuid(); current_version text; previous_version constant text := '2000-01-01-test';
begin
  select value into strict current_version from app_flags where key = 'terms_version';
  assert current_version <> previous_version;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'terms2@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  -- The owner-only activation path is verified separately in isolation/terms.sql and terms.spec.
  update profiles set terms_version = previous_version, terms_accepted_at = now() - interval '1 day' where id = u;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert not public.terms_eligible() and public.terms_status()->>'status' = 'required';
  assert public.terms_status()->>'version' = current_version;
  perform public.accept_terms(current_version);
  assert public.terms_eligible();
  reset role;
end $$;
