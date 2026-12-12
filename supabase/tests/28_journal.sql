-- test: a person sees and changes only their own journal entries
do $$
declare a uuid; sid uuid; ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ea uuid; n int; before_entry jsonb;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, expires_at)
  values (a, 'buy', '4h', 100, 95, 105, 'cancelled', false, now(), now()) returning id into sid;
  insert into auth.users (id, email, instance_id, aud, role) values (ua, 'ja@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into auth.users (id, email, instance_id, aud, role) values (ub, 'jb@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  insert into journal_entries (signal_id, note) values (sid, 'my first trade') returning id into ea;
  assert (select user_id from journal_entries where id = ea) = ua, 'the entry belongs to the signed-in person without sending an id';
  reset role;

  select to_jsonb(j) into strict before_entry from journal_entries j where id = ea and user_id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  select count(*) into n from journal_entries;
  assert n = 0, 'another person sees nothing, got ' || n;
  assert (select count(*) from journal_view) = 0, 'and the view shows nothing';
  update journal_entries set note = 'hijack' where id = ea;
  get diagnostics n = row_count;
  assert n = 0, 'another person cannot change it';
  delete from journal_entries where id = ea;
  get diagnostics n = row_count;
  assert n = 0, 'another person cannot delete it';
  begin
    insert into journal_entries (user_id, signal_id, note) values (ua, sid, 'planted');
    assert false, 'nobody can write an entry for someone else';
  exception when insufficient_privilege then
    assert sqlerrm = 'new row violates row-level security policy for table "journal_entries"', 'expected the journal_entries RLS denial';
  end;
  insert into journal_entries (signal_id, note) values (sid, 'my own trade');
  assert (select count(*) from journal_entries where user_id = ub and signal_id = sid) = 1,
    'the second user can journal the same signal for themselves';
  reset role;
  assert (select note from journal_entries where id = ea) = 'my first trade', 'the entry is untouched';
  assert (select to_jsonb(j) from journal_entries j where id = ea) = before_entry, 'the full entry is unchanged';
end $$;

-- test: the signal's outcome fills in by itself when it closes, and only note and own result can be edited
do $$
declare a uuid; sid uuid; u uuid := gen_random_uuid(); ea uuid; r record; violation_name text;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, status, is_sample, published_at, expires_at, entry_reached_at)
  values (a, 'buy', '1h', 100, 95, 105, 110, 'active', false, now(), now() + interval '1 day', now()) returning id into sid;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'jc@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  insert into journal_entries (signal_id) values (sid) returning id into ea;
  select * into r from journal_view where id = ea;
  assert r.outcome_r is null and not r.is_closed, 'no outcome while the signal is open';
  assert r.entry_price = 100 and r.stop_loss = 95 and r.tp2 = 110, 'the signal''s own levels are shown';
  reset role;

  -- the outcome worker closes it
  update signals set status = 'stopped', closed_at = now(), highest_tp = 1, result_r = 1 where id = sid;
  set local role authenticated;
  select * into r from journal_view where id = ea;
  assert r.is_closed and r.outcome_r = 1, 'the outcome appears without anyone touching the entry';
  update journal_entries set note = 'moved my stop too early', user_result_r = -0.4 where id = ea;
  assert (select user_result_r from journal_view where id = ea) = -0.4 and (select outcome_r from journal_view where id = ea) = 1, 'my own result sits beside the signal outcome';
  assert not has_column_privilege(current_user, 'public.journal_entries', 'signal_id', 'UPDATE')
    and not has_column_privilege(current_user, 'public.journal_entries', 'user_id', 'UPDATE'), 'identity columns lack UPDATE privileges';
  begin update journal_entries set signal_id = gen_random_uuid() where id = ea; assert false, 'the signal cannot be swapped';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table journal_entries', 'expected the journal_entries ACL denial';
  end;
  begin update journal_entries set user_id = gen_random_uuid() where id = ea; assert false, 'the owner cannot be changed';
  exception when insufficient_privilege then
    assert sqlerrm = 'permission denied for table journal_entries', 'expected the journal_entries ACL denial';
  end;
  begin update journal_entries set note = repeat('x', 1001) where id = ea; assert false, 'a note has a limit';
  exception when check_violation then
    get stacked diagnostics violation_name = constraint_name;
    assert violation_name = 'journal_entries_note_check', 'expected the journal note length constraint';
  end;
  begin insert into journal_entries (signal_id) values (sid); assert false, 'one entry per signal';
  exception when unique_violation then
    get stacked diagnostics violation_name = constraint_name;
    assert violation_name = 'journal_entries_user_id_signal_id_key', 'expected the journal user and signal uniqueness constraint';
  end;
  reset role;
  assert exists (select 1 from journal_entries where id = ea and signal_id = sid and user_id = u
    and note = 'moved my stop too early' and user_result_r = -0.4), 'the journal row retains its identity and saved edits';
end $$;

-- test: the summary adds up, with its sample size, and says nothing when nothing has closed
-- three closed signals: R of 1, 3 and -1 -> total 3; two of three reached the first target -> 66.7%
do $$
declare a uuid; u uuid := gen_random_uuid(); s1 uuid; s2 uuid; s3 uuid; s4 uuid; r record;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, closed_at, highest_tp, result_r, entry_reached_at) values
    (a, 'buy', '1h', 100, 95, 105, 110, 115, 'stopped', false, now(), now() - interval '3 days', 1, 1, now()),
    (a, 'buy', '1h', 100, 95, 105, 110, 115, 'tp3_hit', false, now(), now() - interval '2 days', 3, 3, now()),
    (a, 'sell', '1h', 100, 105, 95, 90, 85, 'stopped', false, now(), now() - interval '1 day', 0, -1, now()),
    (a, 'sell', '4h', 100, 105, 95, 90, 85, 'active', false, now(), null, 0, null, now());
  select id into s1 from signals where result_r = 1 and status = 'stopped' order by created_at desc limit 1;
  select id into s2 from signals where status = 'tp3_hit' order by created_at desc limit 1;
  select id into s3 from signals where result_r = -1 and status = 'stopped' order by created_at desc limit 1;
  select id into s4 from signals where status = 'active' and timeframe = '4h' order by created_at desc limit 1;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'jd@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  select * into r from journal_summary;
  assert r.trades = 0 and r.closed = 0 and r.total_r is null and r.first_target_rate is null and r.short_record, 'an empty journal has no figures';
  insert into journal_entries (signal_id) values (s1), (s2), (s3), (s4);
  select * into r from journal_summary;
  assert r.trades = 4, 'four trades, got ' || r.trades;
  assert r.closed = 3, 'three closed, got ' || r.closed;
  assert r.total_r = 3.00, 'total R 3, got ' || r.total_r;
  assert r.first_target_count = 2 and r.first_target_rate = 66.7, 'two of three reached the first target, got ' || r.first_target_rate;
  assert r.date_from < r.date_to and r.short_record, 'a date range and a short record';
  reset role;
end $$;

-- test: a person can delete an entry, and deleting the account deletes the journal
do $$
declare a uuid; sid uuid; u uuid := gen_random_uuid(); ea uuid; n int;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, expires_at)
  values (a, 'buy', '15m', 100, 95, 105, 'cancelled', false, now(), now()) returning id into sid;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'je@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  insert into journal_entries (signal_id, note) values (sid, 'first') returning id into ea;
  delete from journal_entries where id = ea;
  get diagnostics n = row_count;
  assert n = 1, 'a person can delete their own entry';
  insert into journal_entries (signal_id, note) values (sid, 'again');
  perform delete_my_account();
  reset role;
  assert (select count(*) from journal_entries where user_id = u) = 0, 'deleting the account deletes the journal';
  assert exists (select 1 from signals where id = sid), 'and never the signal';
end $$;

-- test: the journal is closed to signed-out users
do $$
begin
  assert not has_table_privilege('anon', 'journal_entries', 'SELECT') and not has_table_privilege('anon', 'journal_view', 'SELECT') and not has_table_privilege('anon', 'journal_summary', 'SELECT'), 'anonymous users read nothing';
end $$;
