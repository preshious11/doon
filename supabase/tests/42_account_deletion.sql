-- test: deleting an account removes the person's rows from every table that holds a user id, and no such table is left without a cascading link
do $$
declare u uuid := gen_random_uuid(); sid uuid; a uuid; t record; left_rows int; n int := 0; unlinked text;
begin
  insert into auth.users (id, email) values (u, 'delete-me@example.test');
  insert into profiles (id) values (u) on conflict do nothing;
  insert into user_markets (user_id, asset_class) values (u, 'crypto') on conflict do nothing;
  insert into notification_settings (user_id) values (u) on conflict do nothing;
  insert into push_tokens (user_id, token, device_platform) values (u, 'ExponentPushToken[delete-me]', 'android');
  select id into a from assets limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 'cancelled', true, now()) returning id into sid;
  insert into journal_entries (user_id, signal_id, note) values (u, sid, 'my note');
  insert into notification_log (user_id, kind, status, title, body) values (u, 'new_signal', 'sent', 'x', 'y');
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform delete_my_account();
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'
           and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') loop
    execute format('select count(*) from public.%I where user_id = $1', t.table_name) into left_rows using u;
    assert left_rows = 0, 'rows left in ' || t.table_name;
    n := n + 1;
  end loop;
  assert (select count(*) from profiles where id = u) = 0, 'profile is gone';
  assert n >= 5, 'the check looked at the user tables';
  select string_agg(c.table_name, ', ') into unlinked
  from information_schema.columns c
  where c.table_schema = 'public' and c.column_name = 'user_id'
    and c.table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
    and not exists (
      select 1 from pg_constraint k join pg_class r on r.oid = k.conrelid join pg_namespace ns on ns.oid = r.relnamespace
      where k.contype = 'f' and k.confdeltype = 'c' and ns.nspname = 'public' and r.relname = c.table_name
        and k.confrelid = 'auth.users'::regclass)
    and c.table_name <> 'push_deliveries'; -- push_deliveries rows are removed through notification_log (log_id cascades)
  assert unlinked is null, 'user_id tables without a cascading link to auth.users: ' || coalesce(unlinked, '');
end $$;
