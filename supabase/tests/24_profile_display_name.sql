-- test: a person can set their own name, within 50 characters, and still cannot write the terms columns
do $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'name@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert account_preferences('{"displayName":"Ada"}',0)->>'status'='success';
  assert (select display_name from profiles where id = u) = 'Ada', 'the name is saved';
  assert account_preferences(jsonb_build_object('displayName',repeat('x',51)),1)->>'status'='invalid';
  assert account_preferences('{"displayName":""}',1)->>'status'='success';
  assert (select display_name is null from profiles where id=u), 'clearing stores null, as before';
  assert account_preferences('{"displayName":"Ada"}',2)->>'status'='success';
  begin
    update profiles set display_name = '' where id = u;
    assert false, 'direct writes must be refused';
  exception when insufficient_privilege then
    assert sqlerrm='permission denied for table profiles';
  end;
  assert not has_column_privilege(current_user, 'public.profiles', 'terms_version', 'UPDATE'), 'terms_version lacks UPDATE privilege';
  begin
    update profiles set terms_version = 'cheat' where id = u;
    assert false, 'the terms columns stay closed';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  reset role;
  assert exists (select 1 from profiles where id = u and display_name = 'Ada' and terms_version is null),
    'the saved name and unaccepted terms are unchanged';
end $$;
