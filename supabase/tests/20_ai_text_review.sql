-- test: generated reason text is not published until a person approves it; the plain rule text is used first
do $$
declare a uuid; c uuid; t timestamptz := date_trunc('hour', now()) - interval '1 hour'; sid uuid;
begin
  select id into a from assets where symbol = 'SOL/USDT';
  update assets set is_stale = false where id = a;
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  update vetting_settings set value = 'false' where key = 'auto_publish';
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(jsonb_build_object('t', to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 101, 'l', 99, 'c', 100, 'v', 1)));
  insert into signal_candidates (asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, rule, candle_open_time, atr, source_ref, rationale, ai_status, ai_text, ai_version)
  values (a, 'buy', 100, 97, 103, 106, 109, '1h', 'ema_cross', t, 2, 'x', 'plain rule text', 'done', 'Generated words about this setup.', 1) returning id into c;
  perform vet_pending();
  perform approve_candidate(c, 'tester');
  perform publish_approved();
  select id into sid from signals where candidate_id = c;
  assert sid is not null, 'the signal is published';
  assert (select reason from signals where id = sid) = 'plain rule text', 'the plain rule text is used until the generated text is approved';
  assert (select reason_version from signals where id = sid) is null, 'no prompt version is recorded for the plain text';

  perform approve_ai_text('reason', c, 'tester');
  assert (select reason from signals where id = sid) = 'Generated words about this setup.', 'approval puts the generated text on the signal';
  assert (select reason_version from signals where id = sid) = 1, 'and records its prompt version';

  perform edit_ai_text('reason', c, 'tester', 'An edited sentence.');
  assert (select ai_approved_at is null from signal_candidates where id = c), 'editing the text asks for approval again';
  assert (select reason from signals where id = sid) = 'Generated words about this setup.', 'the live text does not change until the edit is approved';
  perform approve_ai_text('reason', c, 'tester');
  assert (select reason from signals where id = sid) = 'An edited sentence.', 'the approved edit is shown';
end $$;

-- test: close text waits for approval, any change puts it back to waiting, a rejected one cannot be approved
do $$
declare sid uuid;
begin
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, closed_at)
  values ((select id from assets where symbol = 'DOGE/USDT'), 'buy', '1h', 100, 97, 103, 'stopped', false, now()) returning id into sid;
  update signals set close_text = 'The price reached the entry and then the stop.' where id = sid;
  assert (select close_text_status from signals where id = sid) = 'pending_review', 'new close text waits for review';
  perform approve_ai_text('close', sid, 'tester');
  assert (select close_text_status from signals where id = sid) = 'approved', 'approval shows it';
  assert (select close_text_approved_by from signals where id = sid) = 'tester', 'who approved is stored';
  update signals set close_text = 'A different text.' where id = sid;
  assert (select close_text_status from signals where id = sid) = 'pending_review', 'a changed text is not approved';
  assert (select close_text_approved_at is null from signals where id = sid), 'the old approval is cleared';
  update signals set close_text = '' where id = sid;
  assert (select close_text_status from signals where id = sid) = 'rejected', 'an empty text marks a rejected one';
  begin
    perform approve_ai_text('close', sid, 'tester');
    assert false, 'a rejected text must not be approved';
  exception when others then
    assert sqlerrm like '%no close text waiting%', sqlerrm;
  end;
end $$;

-- test: only the database owner can approve or edit generated text
do $$
begin
  assert not has_function_privilege('anon', 'approve_ai_text(text, uuid, text)', 'EXECUTE'), 'anon must not approve text';
  assert not has_function_privilege('authenticated', 'approve_ai_text(text, uuid, text)', 'EXECUTE'), 'signed-in users must not approve text';
  assert not has_function_privilege('authenticated', 'edit_ai_text(text, uuid, text, text)', 'EXECUTE'), 'signed-in users must not edit text';
end $$;
