-- test: export_my_data, called as a signed-in app user, returns only that person's own data and refuses a signed-out caller
do $$
declare u uuid := gen_random_uuid(); v uuid := gen_random_uuid(); out jsonb; refused boolean := false;
begin
  insert into auth.users (id, email) values (u, 'export-me@example.test'), (v, 'someone-else@example.test');
  insert into profiles (id) values (u), (v) on conflict do nothing;
  insert into user_markets (user_id, asset_class) values (u, 'crypto'), (v, 'forex');

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
  out := export_my_data();
  reset role;
  assert out #>> '{account,email}' = 'export-me@example.test', 'own email is exported';
  assert jsonb_array_length(out -> 'markets') = 1 and out #>> '{markets,0,asset_class}' = 'crypto', 'only own rows are exported';
  assert position('someone-else' in out::text) = 0 and position(v::text in out::text) = 0, 'nothing of another person is exported';
  assert not out ? 'push_tokens', 'device tokens are not exported';

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role authenticated;
  begin
    perform export_my_data();
  exception when raise_exception then
    assert sqlerrm = 'Not signed in', 'expected the signed-out refusal, got: ' || sqlerrm;
    refused := true;
  end;
  reset role;
  assert refused, 'export needs a sign-in';
end $$;
