-- test: export_my_data returns only the signed-in person's own data, and needs a sign-in
do $$
declare u uuid := gen_random_uuid(); v uuid := gen_random_uuid(); out jsonb; failed boolean := false;
begin
  insert into auth.users (id, email) values (u, 'export-me@example.test'), (v, 'someone-else@example.test');
  insert into profiles (id) values (u), (v) on conflict do nothing;
  insert into user_markets (user_id, asset_class) values (u, 'crypto'), (v, 'forex');
  perform set_config('request.jwt.claim.sub', u::text, true);
  out := export_my_data();
  assert out #>> '{account,email}' = 'export-me@example.test', 'own email is exported';
  assert jsonb_array_length(out -> 'markets') = 1 and out #>> '{markets,0,asset_class}' = 'crypto', 'only own rows are exported';
  assert position('someone-else' in out::text) = 0, 'nothing of another person is exported';
  assert not out ? 'push_tokens', 'device tokens are not exported';
  perform set_config('request.jwt.claim.sub', '', true);
  begin perform export_my_data(); exception when others then failed := true; end;
  assert failed, 'export needs a sign-in';
end $$;
