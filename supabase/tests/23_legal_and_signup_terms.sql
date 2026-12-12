-- test: the current Terms and Privacy documents are readable before sign-in, and only the current version is returned
do $$
declare n int;
begin
  assert has_function_privilege('anon', 'current_legal()', 'EXECUTE'), 'anyone can read the current documents';
  select count(*) into n from current_legal();
  assert n = 2, 'both documents are returned, got ' || n;
  assert (select count(distinct version) from current_legal()) = 1, 'one version only';
  assert (select version from current_legal() limit 1) = (select value from app_flags where key = 'terms_version'), 'it is the current version';
  assert (select jsonb_array_length(sections) > 0 from current_legal() where kind = 'terms'), 'the terms have sections';
  assert not has_table_privilege('anon', 'legal_documents', 'SELECT'), 'the table itself is not readable';
  begin update app_flags set value = '2099-01-01' where key = 'terms_version';
    assert false, 'missing documents cannot become active';
  exception when raise_exception then assert sqlerrm='terms_documents_required'; end;
  assert (select count(*) from current_legal()) = 2, 'the valid document pair remains active';
end $$;

-- test: sign-up records the accepted version only when it is the current one, with the database clock
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); cur text;
begin
  select value into cur from app_flags where key = 'terms_version';
  insert into auth.users (id, email, instance_id, aud, role, raw_user_meta_data) values
    (a, 'sign-a@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', jsonb_build_object('terms_version', cur, 'terms_accepted_at', '1999-01-01T00:00:00Z')),
    (b, 'sign-b@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', jsonb_build_object('terms_version', '1999-01-01')),
    (c, 'sign-c@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '{}'::jsonb),
    (d, 'sign-d@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', jsonb_build_object('terms_version', cur));
  assert (select terms_version from profiles where id = a) = cur, 'the current version is recorded';
  assert (select terms_accepted_at from profiles where id = a) > now() - interval '1 minute', 'the time comes from the database, not from the app';
  assert (select terms_version is null and terms_accepted_at is null from profiles where id = b), 'an old version is not recorded';
  assert (select terms_version is null from profiles where id = c), 'no version, nothing recorded';
  assert (select terms_version = cur from profiles where id = d), 'the version alone is enough';
  assert (select count(*) from notification_settings where user_id in (a, b, c, d)) = 4, 'the rest of sign-up still happens';
end $$;
