-- Row-level security isolation tests: user A can never read, change, delete or take over user B's rows.
-- Run on a TEST database (doon_test), never production. Every block rolls back, nothing persists.
-- Style: one "-- test:" title, then a do $$ ... $$ block with assert. Users are created in auth.users (the signup trigger makes profiles).
-- Needs the seed catalogue (assets, platforms) that the other suites also rely on.

-- test: profiles: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-profiles@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-profiles@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  update profiles set display_name = 'Bee' where id = b;
  select to_jsonb(t) into strict before_a from profiles t where id = a;
  select to_jsonb(t) into strict before_b from profiles t where id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from profiles where id = a;
  assert n = 1, 'A must see their own profiles row';
  -- read
  select count(*) into n from profiles where id = b;
  assert n = 0, 'A must not read B rows in profiles';
  select count(*) into n from profiles;
  assert n = 1, 'A sees only their own row in profiles, not the whole table';
  -- RLS filters the update of B's existing row.
  update profiles set display_name = 'hacked' where id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in profiles';
  -- delete B's row
  assert not has_table_privilege(current_user, 'public.profiles', 'DELETE'), 'DELETE privilege is absent';
  begin
    delete from profiles where id = b;
    assert false, 'cross-user delete must be denied';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  -- insert a row owned by B
  assert not has_column_privilege(current_user, 'public.profiles', 'id', 'INSERT'), 'profile id lacks INSERT privilege';
  begin
    insert into profiles (id) values (b);
    assert false, 'A must not insert a profiles row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  -- take over: move A's own row to B
  assert not has_column_privilege(current_user, 'public.profiles', 'id', 'UPDATE'), 'the owner column lacks UPDATE privilege';
  begin
    update profiles set id = b where id = a;
    assert false, 'A must not hand their profiles row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table profiles', 'expected the profiles ACL denial';
  end;
  reset role;

  assert (select to_jsonb(t) from profiles t where id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from profiles t where id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from profiles where id = b;
  assert n = 1, 'B still has exactly one profiles row';
  assert (select display_name from profiles where id = b) = 'Bee', 'B profile name unchanged';
  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from profiles where id = a;
  assert n = 0, 'B must not read A rows in profiles';
  assert (select count(*) from profiles where id = b) = 1, 'B can read their own row';
  update profiles set display_name = 'hacked' where id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  reset role;
end $$;

-- test: journal_entries: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb; sid uuid; aid uuid;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-journal_entries@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-journal_entries@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  select id into aid from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = aid and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (aid, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now(), now() + interval '1 day') returning id into sid;
  insert into journal_entries (user_id, signal_id, note) values (b, sid, 'b private note');
  insert into journal_entries (user_id, signal_id, note) values (a, sid, 'a own note');
  select to_jsonb(t) into strict before_a from journal_entries t where user_id = a;
  select to_jsonb(t) into strict before_b from journal_entries t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from journal_entries where user_id = a;
  assert n = 1, 'A must see their own journal_entries row';
  -- read
  select count(*) into n from journal_entries where user_id = b;
  assert n = 0, 'A must not read B rows in journal_entries';
  select count(*) into n from journal_entries;
  assert n = 1, 'A sees only their own row in journal_entries, not the whole table';
  -- RLS filters the update of B's existing row.
  update journal_entries set note = 'hacked' where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in journal_entries';
  -- delete B's row
  delete from journal_entries where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not delete B rows in journal_entries';
  -- insert a row owned by B
  begin
    insert into journal_entries (user_id, signal_id, note) values (b, sid, 'forged by a');
    assert false, 'A must not insert a journal_entries row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "journal_entries"', 'expected the journal_entries RLS denial';
  end;
  -- take over: move A's own row to B
  assert not has_column_privilege(current_user, 'public.journal_entries', 'user_id', 'UPDATE'), 'the owner column lacks UPDATE privilege';
  begin
    update journal_entries set user_id = b where user_id = a;
    assert false, 'A must not hand their journal_entries row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table journal_entries', 'expected the journal_entries ACL denial';
  end;
  reset role;

  assert (select to_jsonb(t) from journal_entries t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from journal_entries t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from journal_entries where user_id = b;
  assert n = 1, 'B still has exactly one journal_entries row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from journal_entries where user_id = a;
  assert n = 0, 'B must not read A rows in journal_entries';
  assert (select count(*) from journal_entries where user_id = b) = 1, 'B can read their own row';
  update journal_entries set note = 'hacked' where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  delete from journal_entries where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can delete their own row';
  reset role;
end $$;

-- test: push_tokens: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-push_tokens@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-push_tokens@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  insert into push_tokens (user_id, token, device_platform) values (b, 'ExponentPushToken[b-device]', 'android');
  insert into push_tokens (user_id, token, device_platform) values (a, 'ExponentPushToken[a-device]', 'android');
  select to_jsonb(t) into strict before_a from push_tokens t where user_id = a;
  select to_jsonb(t) into strict before_b from push_tokens t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from push_tokens where user_id = a;
  assert n = 1, 'A must see their own push_tokens row';
  -- read
  select count(*) into n from push_tokens where user_id = b;
  assert n = 0, 'A must not read B rows in push_tokens';
  select count(*) into n from push_tokens;
  assert n = 1, 'A sees only their own row in push_tokens, not the whole table';
  begin
    update push_tokens set user_id=a where user_id=b;
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  begin
    delete from push_tokens where user_id=b;
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  begin
    insert into push_tokens(user_id,token,device_platform) values(b,'ExponentPushToken[forged]','android');
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  begin
    update push_tokens set user_id=b where user_id=a;
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  reset role;

  assert (select to_jsonb(t) from push_tokens t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from push_tokens t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from push_tokens where user_id = b;
  assert n = 1, 'B still has exactly one push_tokens row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from push_tokens where user_id = a;
  assert n = 0, 'B must not read A rows in push_tokens';
  assert (select count(*) from push_tokens where user_id = b) = 1, 'B can read their own row';
  begin
    update push_tokens set token='ExponentPushToken[changed]' where user_id=b;
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  begin
    delete from push_tokens where user_id=b;
    assert false, 'registration writes require the ownership RPC';
  exception when insufficient_privilege then
    assert sqlstate = '42501' and sqlerrm = 'permission denied for table push_tokens',
      'expected the push_tokens table privilege to refuse the write';
  end;
  reset role;
  assert (select to_jsonb(t) from push_tokens t where user_id = b) = before_b, 'B''s refused writes changed nothing';
  assert (select to_jsonb(t) from push_tokens t where user_id = a) = before_a, 'A''s row is still unchanged';
end $$;

-- test: watchlist_items: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb; aid uuid;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-watchlist_items@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-watchlist_items@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  select id into aid from assets order by symbol limit 1;
  insert into watchlist_items (user_id, asset_id) values (b, aid);
  insert into watchlist_items (user_id, asset_id) values (a, aid);
  select to_jsonb(t) into strict before_a from watchlist_items t where user_id = a;
  select to_jsonb(t) into strict before_b from watchlist_items t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from watchlist_items where user_id = a;
  assert n = 1, 'A must see their own watchlist_items row';
  -- read
  select count(*) into n from watchlist_items where user_id = b;
  assert n = 0, 'A must not read B rows in watchlist_items';
  select count(*) into n from watchlist_items;
  assert n = 1, 'A sees only their own row in watchlist_items, not the whole table';
  -- RLS filters the update of B's existing row.
  update watchlist_items set asset_id = (select id from assets order by symbol offset 1 limit 1) where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in watchlist_items';
  -- delete B's row
  delete from watchlist_items where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not delete B rows in watchlist_items';
  -- insert a row owned by B
  begin
    insert into watchlist_items (user_id, asset_id) values (b, (select id from assets order by symbol offset 1 limit 1));
    assert false, 'A must not insert a watchlist_items row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "watchlist_items"', 'expected the watchlist_items RLS denial';
  end;
  -- take over: move A's own row to B
  begin
    update watchlist_items set user_id = b where user_id = a;
    assert false, 'A must not hand their watchlist_items row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "watchlist_items"', 'expected the watchlist_items RLS denial';
  end;
  reset role;

  assert (select to_jsonb(t) from watchlist_items t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from watchlist_items t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from watchlist_items where user_id = b;
  assert n = 1, 'B still has exactly one watchlist_items row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from watchlist_items where user_id = a;
  assert n = 0, 'B must not read A rows in watchlist_items';
  assert (select count(*) from watchlist_items where user_id = b) = 1, 'B can read their own row';
  update watchlist_items set asset_id = (select id from assets order by symbol offset 1 limit 1) where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  delete from watchlist_items where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can delete their own row';
  reset role;
end $$;

-- test: user_markets: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-user_markets@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-user_markets@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  insert into user_markets (user_id, asset_class) values (b, 'crypto');
  insert into user_markets (user_id, asset_class) values (a, 'forex');
  select to_jsonb(t) into strict before_a from user_markets t where user_id = a;
  select to_jsonb(t) into strict before_b from user_markets t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from user_markets where user_id = a;
  assert n = 1, 'A must see their own user_markets row';
  -- read
  select count(*) into n from user_markets where user_id = b;
  assert n = 0, 'A must not read B rows in user_markets';
  select count(*) into n from user_markets;
  assert n = 1, 'A sees only their own row in user_markets, not the whole table';
  -- RLS filters the update of B's existing row.
  update user_markets set asset_class = 'commodity' where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in user_markets';
  -- delete B's row
  delete from user_markets where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not delete B rows in user_markets';
  -- insert a row owned by B
  begin
    insert into user_markets (user_id, asset_class) values (b, 'stock');
    assert false, 'A must not insert a user_markets row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "user_markets"', 'expected the user_markets RLS denial';
  end;
  -- take over: move A's own row to B
  begin
    update user_markets set user_id = b where user_id = a;
    assert false, 'A must not hand their user_markets row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "user_markets"', 'expected the user_markets RLS denial';
  end;
  reset role;

  assert (select to_jsonb(t) from user_markets t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from user_markets t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from user_markets where user_id = b;
  assert n = 1, 'B still has exactly one user_markets row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from user_markets where user_id = a;
  assert n = 0, 'B must not read A rows in user_markets';
  assert (select count(*) from user_markets where user_id = b) = 1, 'B can read their own row';
  update user_markets set asset_class = 'commodity' where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  delete from user_markets where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can delete their own row';
  reset role;
end $$;

-- test: user_platforms: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb; pid uuid;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-user_platforms@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-user_platforms@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  select id into pid from platforms order by name limit 1;
  insert into user_platforms (user_id, platform_id) values (b, pid);
  insert into user_platforms (user_id, platform_id) values (a, pid);
  select to_jsonb(t) into strict before_a from user_platforms t where user_id = a;
  select to_jsonb(t) into strict before_b from user_platforms t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from user_platforms where user_id = a;
  assert n = 1, 'A must see their own user_platforms row';
  -- read
  select count(*) into n from user_platforms where user_id = b;
  assert n = 0, 'A must not read B rows in user_platforms';
  select count(*) into n from user_platforms;
  assert n = 1, 'A sees only their own row in user_platforms, not the whole table';
  -- RLS filters the update of B's existing row.
  update user_platforms set platform_id = (select id from platforms order by name offset 1 limit 1) where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in user_platforms';
  -- delete B's row
  delete from user_platforms where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not delete B rows in user_platforms';
  -- insert a row owned by B
  begin
    insert into user_platforms (user_id, platform_id) values (b, (select id from platforms order by name offset 1 limit 1));
    assert false, 'A must not insert a user_platforms row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "user_platforms"', 'expected the user_platforms RLS denial';
  end;
  -- take over: move A's own row to B
  begin
    update user_platforms set user_id = b where user_id = a;
    assert false, 'A must not hand their user_platforms row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "user_platforms"', 'expected the user_platforms RLS denial';
  end;
  reset role;

  assert (select to_jsonb(t) from user_platforms t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from user_platforms t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from user_platforms where user_id = b;
  assert n = 1, 'B still has exactly one user_platforms row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from user_platforms where user_id = a;
  assert n = 0, 'B must not read A rows in user_platforms';
  assert (select count(*) from user_platforms where user_id = b) = 1, 'B can read their own row';
  update user_platforms set platform_id = (select id from platforms order by name offset 1 limit 1) where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  delete from user_platforms where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can delete their own row';
  reset role;
end $$;

-- test: notification_settings: user A cannot read, change, delete or take over user B's rows
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n integer; before_a jsonb; before_b jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-notification_settings@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-notification_settings@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  insert into notification_settings (user_id) values (b) on conflict (user_id) do nothing;
  insert into notification_settings (user_id) values (a) on conflict (user_id) do nothing;
  select to_jsonb(t) into strict before_a from notification_settings t where user_id = a;
  select to_jsonb(t) into strict before_b from notification_settings t where user_id = b;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;

  -- control: A sees their own row, so the checks below are not passing on an empty table
  select count(*) into n from notification_settings where user_id = a;
  assert n = 1, 'A must see their own notification_settings row';
  -- read
  select count(*) into n from notification_settings where user_id = b;
  assert n = 0, 'A must not read B rows in notification_settings';
  select count(*) into n from notification_settings;
  assert n = 1, 'A sees only their own row in notification_settings, not the whole table';
  -- RLS filters the update of B's existing row.
  update notification_settings set news = not news where user_id = b;
  get diagnostics n = row_count;
  assert n = 0, 'A must not update B rows in notification_settings';
  -- delete B's row
  assert not has_table_privilege(current_user, 'public.notification_settings', 'DELETE'), 'DELETE privilege is absent';
  begin
    delete from notification_settings where user_id = b;
    assert false, 'cross-user delete must be denied';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table notification_settings', 'expected the notification_settings ACL denial';
  end;
  -- insert a row owned by B
  begin
    insert into notification_settings (user_id) values (b);
    assert false, 'A must not insert a notification_settings row owned by B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "notification_settings"', 'expected the notification_settings RLS denial';
  end;
  -- take over: move A's own row to B
  begin
    update notification_settings set user_id = b where user_id = a;
    assert false, 'A must not hand their notification_settings row to B';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "notification_settings"', 'expected the notification_settings RLS denial';
  end;
  reset role;

  assert (select to_jsonb(t) from notification_settings t where user_id = a) = before_a, 'A retains the original row';
  assert (select to_jsonb(t) from notification_settings t where user_id = b) = before_b, 'B retains the original row';
  -- B's data is untouched
  select count(*) into n from notification_settings where user_id = b;
  assert n = 1, 'B still has exactly one notification_settings row';

  -- and B can see it
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  set local role authenticated;
  select count(*) into n from notification_settings where user_id = a;
  assert n = 0, 'B must not read A rows in notification_settings';
  assert (select count(*) from notification_settings where user_id = b) = 1, 'B can read their own row';
  update notification_settings set news = not news where user_id = b;
  get diagnostics n = row_count;
  assert n = 1, 'B can update their own row';
  reset role;
end $$;

-- test: notification_log and push_deliveries are closed to app roles (no grants, no policies)
do $$
declare r text; t text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    foreach t in array array['notification_log', 'push_deliveries'] loop
      assert not has_table_privilege(r, 'public.' || t, 'select'), r || ' must not select from ' || t;
      assert not has_table_privilege(r, 'public.' || t, 'insert'), r || ' must not insert into ' || t;
      assert not has_table_privilege(r, 'public.' || t, 'update'), r || ' must not update ' || t;
      assert not has_table_privilege(r, 'public.' || t, 'delete'), r || ' must not delete from ' || t;
    end loop;
  end loop;
  assert (select relrowsecurity from pg_class where oid = 'public.notification_log'::regclass), 'RLS on notification_log';
  assert (select relrowsecurity from pg_class where oid = 'public.push_deliveries'::regclass), 'RLS on push_deliveries';
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform count(*) from notification_log;
    assert false, 'authenticated must not read notification_log';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table notification_log', 'expected the notification_log ACL denial';
  end;
  reset role;
end $$;

-- test: anon cannot read or write any user-owned table
do $$
declare t text;
begin
  foreach t in array array['profiles','journal_entries','push_tokens','watchlist_items','user_markets','user_platforms','notification_settings','notification_log','push_deliveries'] loop
    assert not has_table_privilege('anon', 'public.' || t, 'select'), 'anon must not select ' || t;
    assert not has_table_privilege('anon', 'public.' || t, 'insert'), 'anon must not insert ' || t;
    assert not has_table_privilege('anon', 'public.' || t, 'update'), 'anon must not update ' || t;
    assert not has_table_privilege('anon', 'public.' || t, 'delete'), 'anon must not delete ' || t;
  end loop;
end $$;

-- test: every table with a user_id column has RLS on and a policy that names auth.uid()
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join pg_class k on k.relname = c.table_name and k.relnamespace = 'public'::regnamespace and k.relkind = 'r'
           where c.table_schema = 'public' and c.column_name = 'user_id' loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'RLS must be on for ' || t;
    if has_table_privilege('authenticated', 'public.' || t, 'select') then
      assert exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and qual like '%auth.uid()%'), 'a user-scoped policy must exist for ' || t;
    end if;
  end loop;
end $$;

-- test: journal_view and journal_summary only ever show the caller's own entries
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); sid uuid; aid uuid; n integer;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a-jv@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b-jv@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  select id into aid from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = aid and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, expires_at)
  values (aid, 'buy', '1h', 100, 97, 103, 'active', false, now(), now() + interval '1 day') returning id into sid;
  insert into journal_entries (user_id, signal_id, note) values (a, sid, 'a'), (b, sid, 'b one');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  set local role authenticated;
  select count(*) into n from journal_view;
  assert n = 1, 'journal_view shows only the caller''s entries';
  assert not exists (select 1 from journal_view where note like 'b%'), 'B note is not visible in journal_view';
  assert (select trades from journal_summary) = 1, 'journal_summary counts only the caller''s entries';
  reset role;
end $$;

-- test: security definer functions callable by app roles are limited to the audited list (report_app_error comes from 20261204000300_protection.sql, not yet in production)
do $$
declare extra text;
begin
  select string_agg(p.proname, ', ') into extra
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
    and p.proname not in ('accept_terms', 'current_legal', 'delete_my_account', 'quiet_market_summary', 'report_app_error', 'app_status', 'export_my_data', 'market_data_state')
    and not (not has_function_privilege('anon',p.oid,'execute') and p.oid in (
      'public.new_push_installation()'::regprocedure, 'public.begin_push_enrollment(uuid,text,uuid,text,text)'::regprocedure,
      'public.complete_push_enrollment(uuid,text,uuid,uuid,text,text)'::regprocedure))
    and p.oid not in ('public.push_binding_ack(uuid,text,uuid,text)'::regprocedure, 'public.revoke_push_binding(uuid,text,uuid)'::regprocedure);
  assert extra is null, 'unexpected security definer functions open to app roles: ' || coalesce(extra, '');
  assert not has_function_privilege('anon', 'public.delete_my_account()'::regprocedure, 'execute'), 'anon must not delete accounts';
  assert not has_function_privilege('anon', 'public.accept_terms(text)'::regprocedure, 'execute'), 'anon must not accept terms';
end $$;
