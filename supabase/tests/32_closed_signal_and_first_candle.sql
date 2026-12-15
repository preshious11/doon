-- test: a closed signal cannot be reopened or have its result rewritten, even by a direct update; the audited function can, and leaves a row
do $$
declare a uuid; sid uuid; failure_context text; before_signal jsonb; before_events bigint;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at, entry_reached_at, closed_at, result_r)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'stopped', false, now() - interval '3 hours', now() + interval '1 day', now() - interval '2 hours', now() - interval '1 hour', -1) returning id into sid;
  select to_jsonb(s) into strict before_signal from signals s where id = sid;
  select count(*) into before_events from signal_events where signal_id = sid;
  begin update signals set status = 'active' where id = sid; assert false, 'reopen must be blocked';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected guard_closed_signal to raise the denial';
  end;
  begin update signals set result_r = 5 where id = sid; assert false, 'result must be locked';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected guard_closed_signal to raise the denial';
  end;
  begin update signals set closed_at = null where id = sid; assert false, 'closed_at must be locked';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected guard_closed_signal to raise the denial';
  end;
  begin update signals set highest_tp = 3 where id = sid; assert false, 'highest_tp must be locked';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected guard_closed_signal to raise the denial';
  end;
  begin perform close_signal(sid, 'tp3_hit', 'tp3_hit', 109, now(), 'again'); assert false, 'closing twice must be blocked';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$'
      and failure_context ~ ('(^|' || chr(10) || ')PL/pgSQL function (public[.])?close_signal[(]'),
      'expected guard_closed_signal to raise the denial';
  end;
  assert (select to_jsonb(s) from signals s where id = sid) = before_signal, 'the closed row is unchanged';
  assert (select count(*) from signal_events where signal_id = sid) = before_events, 'the failed close added no events';
  update signals set reason = 'text can still be written' where id = sid;
  assert (select reason from signals where id = sid) = 'text can still be written', 'the reason remains writable';
  assert (select status from signals where id = sid) = 'stopped' and (select result_r from signals where id = sid) = -1, 'nothing changed';
  perform audited_signal_result_change(sid, '{"result_r": -0.5}'::jsonb, 'test correction', 'test');
  assert (select result_r from signals where id = sid) = -0.5, 'the audited function changes the result';
  assert (select count(*) from signal_audit where signal_id = sid and action = 'change_result' and (old_values->>'result_r')::numeric = -1) = 1, 'old value recorded';
  begin update signals set result_r = 9 where id = sid; assert false, 'the switch closes again';
  exception when insufficient_privilege then
    get stacked diagnostics failure_context = pg_exception_context;
    assert sqlerrm = 'A closed signal cannot be reopened or have its result changed'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?guard_closed_signal[(][^)]*[)] line [0-9]+ at RAISE$',
      'expected guard_closed_signal to raise the denial';
  end;
  begin perform audited_signal_result_change(sid, '{"entry_price": 1}'::jsonb, 'x', 'test'); assert false, 'only results';
  exception when raise_exception then
    get stacked diagnostics failure_context = pg_exception_context;
    if (sqlerrm = 'Only the result can be changed here, not entry_price'
      and split_part(failure_context, chr(10), 1) ~ '^PL/pgSQL function (public[.])?audited_signal_result_change[(]uuid,jsonb,text,text[)] line [0-9]+ at RAISE$') is not true then
      raise;
    end if;
  end;
end $$;

-- test: open signals still move through their statuses and close normally
do $$
declare a uuid; sid uuid;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, now(), now() + interval '1 day') returning id into sid;
  update signals set status = 'tp1_hit', highest_tp = 1, entry_reached_at = now() where id = sid;
  perform close_signal(sid, 'stopped', 'stopped', 97, now(), 'stop');
  assert (select status from signals where id = sid) = 'stopped' and (select result_r from signals where id = sid) is not null, 'closing works';
end $$;

-- test: a stop hit in the candle that followed the signal candle (the one forming when the signal was published) is not missed
do $$
declare a uuid; sid uuid; k uuid; t0 timestamptz := date_trunc('hour', now()) - interval '2 hours';
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, status, reviewed_by, reviewed_at, vetted_at)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t0, 2, 'x', 'accepted', 'test', now(), now()) returning id into k;
  -- published 5 minutes into the candle that follows the signal candle
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at, candidate_id, rule)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0 + interval '65 minutes', now() + interval '1 day', k, 'ema_cross') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char(t0 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 100.5, 'l', 96, 'c', 97.5, 'v', 1)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  assert (select status from signals where id = sid) = 'stopped', 'the stop hit in the first candle after the signal candle is recorded, got ' || (select status::text from signals where id = sid);
end $$;
