-- test: a person can set their own name, within 50 characters, and still cannot write the terms columns
do $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'name@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update profiles set display_name = 'Ada' where id = u;
  assert (select display_name from profiles where id = u) = 'Ada', 'the name is saved';
  begin
    update profiles set display_name = repeat('x', 51) where id = u;
    assert false, 'a name over 50 characters must be refused';
  exception when check_violation then null;
  end;
  begin
    update profiles set display_name = '' where id = u;
    assert false, 'an empty name must be refused';
  exception when check_violation then null;
  end;
  begin
    update profiles set terms_version = 'cheat' where id = u;
    assert false, 'the terms columns stay closed';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
