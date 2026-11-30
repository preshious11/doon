-- test: levels of a published signal cannot be updated, other columns still can
do $$
declare a uuid; sid uuid;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now(), now() + interval '1 day') returning id into sid;
  begin update signals set entry_price = 101 where id = sid; assert false, 'entry must be locked';
  exception when insufficient_privilege then null; end;
  begin update signals set stop_loss = 96 where id = sid; assert false, 'stop must be locked';
  exception when insufficient_privilege then null; end;
  begin update signals set tp1 = 104 where id = sid; assert false, 'target 1 must be locked';
  exception when insufficient_privilege then null; end;
  begin update signals set tp3 = null where id = sid; assert false, 'removing a target must be locked';
  exception when insufficient_privilege then null; end;
  begin update signals set timeframe = '4h' where id = sid; assert false, 'timeframe must be locked';
  exception when insufficient_privilege then null; end;
  update signals set entry_price = entry_price where id = sid;
  update signals set status = 'tp1_hit', highest_tp = 1 where id = sid;
  assert (select status from signals where id = sid) = 'tp1_hit', 'status changes stay allowed';
end $$;

-- test: a published signal and its events cannot be deleted or truncated
do $$
declare a uuid; sid uuid;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, expires_at)
  values (a, 'sell', '1h', 100, 103, 97, 'active', false, now(), now() + interval '1 day') returning id into sid;
  insert into signal_events (signal_id, kind) values (sid, 'published');
  begin delete from signals where id = sid; assert false, 'delete must be blocked';
  exception when insufficient_privilege then null; end;
  begin delete from signal_events where signal_id = sid; assert false, 'event delete must be blocked';
  exception when insufficient_privilege then null; end;
  begin truncate signals cascade; assert false, 'truncate must be blocked';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from signals where id = sid) = 1, 'the signal is still there';
end $$;

-- test: the audited functions change levels and delete, and always leave an audit row
do $$
declare a uuid; sid uuid;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 'active', false, now(), now() + interval '1 day') returning id into sid;
  perform audited_signal_change(sid, '{"stop_loss": 96.5}'::jsonb, 'typo in the stop', 'test');
  assert (select stop_loss from signals where id = sid) = 96.5, 'the stop is changed';
  assert (select entry_price from signals where id = sid) = 100, 'other levels are untouched';
  assert (select (old_values->>'stop_loss')::numeric from signal_audit where signal_id = sid) = 97, 'the old stop is recorded';
  assert (select count(*) from signal_audit where signal_id = sid and action = 'change_levels' and changed_by = 'test' and reason = 'typo in the stop') = 1, 'who, why and when are recorded';
  begin update signals set stop_loss = 90 where id = sid; assert false, 'the switch closes again after the audited call';
  exception when insufficient_privilege then null; end;
  begin perform audited_signal_change(sid, '{"status": "stopped"}'::jsonb, 'x', 'test'); assert false, 'only levels are accepted';
  exception when raise_exception then null; end;
  begin perform audited_signal_change(sid, '{"stop_loss": 95}'::jsonb, '  ', 'test'); assert false, 'a reason is required';
  exception when check_violation then null; end;
  insert into signal_events (signal_id, kind) values (sid, 'published');
  perform audited_signal_delete(sid, 'published by mistake', 'test');
  assert not exists (select 1 from signals where id = sid), 'the signal is deleted';
  assert (select count(*) from signal_audit where signal_id = sid and action = 'delete') = 1, 'the delete is recorded';
end $$;

-- test: app roles cannot call the audited functions or read the audit table
do $$
begin
  assert not has_function_privilege('authenticated', 'audited_signal_change(uuid, jsonb, text, text)', 'EXECUTE'), 'signed-in users cannot change levels';
  assert not has_function_privilege('anon', 'audited_signal_delete(uuid, text, text)', 'EXECUTE'), 'anonymous users cannot delete';
  assert has_function_privilege('service_role', 'audited_signal_change(uuid, jsonb, text, text)', 'EXECUTE'), 'the service role can';
  assert not has_table_privilege('authenticated', 'signal_audit', 'SELECT'), 'the audit table is closed to app users';
  assert not has_table_privilege('authenticated', 'signals', 'UPDATE'), 'app users cannot update signals';
  assert not has_table_privilege('authenticated', 'signals', 'DELETE'), 'app users cannot delete signals';
end $$;

-- test: the outcome worker and account deletion still work with the guard in place
do $$
declare a uuid; sid uuid; t0 timestamptz := date_trunc('hour', now()) - interval '5 hours'; u uuid := gen_random_uuid();
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, now() + interval '1 day') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char(t0 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 102, 'l', 99.5, 'c', 101),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 103.5, 'l', 100.5, 'c', 103)));
  perform track_outcomes();
  assert (select status from signals where id = sid) = 'tp1_hit', 'the outcome worker still moves the status';
  assert (select entry_price from signals where id = sid) = 100, 'and leaves the levels alone';
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'imm@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform delete_my_account();
  reset role;
  assert exists (select 1 from signals where id = sid), 'deleting an account never deletes signals';
end $$;

-- test: the signal history lists events and corrected levels, and keeps the reason private
do $$
declare a uuid; sid uuid; u uuid := gen_random_uuid(); n int;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 'active', false, now(), now() + interval '1 day') returning id into sid;
  insert into signal_events (signal_id, kind) values (sid, 'published');
  perform audited_signal_change(sid, '{"stop_loss": 96.5}'::jsonb, 'secret reason', 'test');
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'hist@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from signal_history where signal_id = sid;
  assert n = 2, 'one event and one correction, got ' || n;
  assert (select (change->'stop_loss'->>'to')::numeric from signal_history where signal_id = sid and kind = 'levels_changed') = 96.5, 'the new stop is shown';
  assert not (select to_jsonb(h)::text like '%secret reason%' from signal_history h where kind = 'levels_changed' and signal_id = sid), 'the reason stays private';
  reset role;
end $$;
