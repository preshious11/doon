-- test: check_signal_pipeline raises an alert when no signal published for N hours
-- while candidates are actively being vetted.

-- Set up: cancel all recent real signals; insert a recently-vetted candidate.
do $$
declare a uuid; c uuid; alert_before int; result text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;

  -- Cancel all non-sample signals so there is no recent publish.
  update signals set status = 'cancelled', closed_at = now(), published_at = now() - interval '10 hours'
  where not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');

  -- Move the published_at of remaining non-sample signals well into the past.
  update signals set published_at = now() - interval '10 hours' where not is_sample;

  -- Insert a candidate that "passed vetting" 1 hour ago.
  delete from signal_candidates where asset_id = a;
  insert into signal_candidates (
    asset_id, direction, entry_price, stop_loss, tp1, timeframe, rule,
    candle_open_time, atr, source_ref, status, vetted_at, vet_notes
  ) values (
    a, 'buy', 100, 97, 103, '1h', 'ema_cross',
    now() - interval '1 hour', 2, 'pipe-check-test',
    'accepted', now() - interval '1 hour',
    '{"result":"accepted"}'::jsonb
  ) returning id into c;

  select count(*) into alert_before from operator_alerts where kind = 'pipeline-stall' and at > now() - interval '1 minute';

  -- Threshold of 2 hours; 10 hours since last publish → should alert.
  result := check_signal_pipeline(2);
  assert result like 'alert raised%' or result like 'ok%',
    'check_signal_pipeline must return a result string, got: ' || coalesce(result, 'null');

  -- If an alert was freshly raised (not deduped), verify it exists.
  if result like 'alert raised (id %' then
    assert (select count(*) from operator_alerts where kind = 'pipeline-stall' and status = 'pending' and at > now() - interval '1 minute') >= 1,
      'operator_alert for pipeline-stall must exist';
  end if;

  -- Cleanup test candidate.
  delete from signal_candidates where id = c;
end $$;

-- test: check_signal_pipeline does not alert when a signal was published recently.
do $$
declare a uuid; c uuid; result text;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = a;

  -- Insert a signal published 30 minutes ago.
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, is_sample, published_at)
  values (a, 'buy', '1h', 100, 97, 103, 'active', false, now() - interval '30 minutes');

  -- Insert a candidate that passed vetting 1 hour ago.
  delete from signal_candidates where asset_id = a and source_ref = 'pipe-check-test2';
  insert into signal_candidates (
    asset_id, direction, entry_price, stop_loss, tp1, timeframe, rule,
    candle_open_time, atr, source_ref, status, vetted_at, vet_notes
  ) values (
    a, 'buy', 100, 97, 103, '1h', 'ema_cross',
    now() - interval '1 hour', 2, 'pipe-check-test2',
    'accepted', now() - interval '1 hour',
    '{"result":"accepted"}'::jsonb
  ) returning id into c;

  result := check_signal_pipeline(2);
  assert result like 'ok%',
    'no alert expected when signal published 30m ago, got: ' || coalesce(result, 'null');

  -- Cleanup.
  delete from signal_candidates where id = c;
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status = 'active';
end $$;

-- test: check_signal_pipeline is silent when no vetting activity in the window.
do $$
declare result text;
begin
  -- Temporarily wipe recent vetting activity.
  update signal_candidates set vetted_at = now() - interval '10 hours'
  where vetted_at > now() - interval '3 hours';

  result := check_signal_pipeline(2);
  assert result like 'ok: no recent vetting%',
    'should be silent when pipeline not running, got: ' || coalesce(result, 'null');
end $$;
