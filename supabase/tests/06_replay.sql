-- test: end-to-end replay feeds historical crypto candles through collector, vetter, approval, publisher, and outcome worker
select set_config('doon.audited_override','on',true); update vetting_settings set value='5' where key='max_publish_delay_fraction'; delete from latest_prices; update vetting_settings set value='true' where key like 'rule_enabled:%'; -- fixtures age old signals and use candles only
do $$
declare
  a uuid;
  c_id uuid;
  s_id uuid;
  t0 timestamptz := date_trunc('hour', now()) - interval '210 hours';
  i int;
  px numeric;
  rows jsonb := '[]'::jsonb;
  sig record;
  ev_count int;
begin
  select id into a from assets where symbol = 'ADA/USDT';
  update assets set is_stale = false where id = a;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '5 days' where not is_sample;
  update vetting_settings set value = 'false' where key = 'auto_publish';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  delete from rule_runs where asset_id = a;

  -- 1. Build 210 hourly candles: an established uptrend, a pullback, then a fresh rise that triggers ema_cross on the last bar (1 hour ago)
  --    while price is above the 200-period average, as the confirmation gate requires.
  for i in 0..209 loop
    px := case when i < 150 then 60 + i * 0.4 when i < 190 then 120 - (i - 150) * 0.5 else 100 + (i - 190) * 0.6 end;
    rows := rows || jsonb_build_object(
      't', to_char((t0 + i * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', px, 'h', px + 0.3, 'l', px - 0.3, 'c', px, 'v', 10
    );
  end loop;
  perform upsert_candles(a, '1h', 'replay', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'replay' and is_final and open_time + interval '1 hour' <= now();

  -- 2. Collector
  perform collect_candidates();
  -- the collector marks new candidates as waiting for generated text; this test does not generate any
  update signal_candidates set ai_status = 'skipped' where asset_id = a;
  select id into c_id from signal_candidates where asset_id = a and status = 'pending' order by created_at desc limit 1;
  assert c_id is not null, 'collector must produce a candidate';

  -- 3. Vetter
  perform vet_pending();
  assert (select status = 'pending' and vetted_at is not null from signal_candidates where id = c_id), 'candidate must pass vetter';

  -- 4. Approval + Publisher
  perform approve_candidate(c_id, 'replay-test');
  perform publish_approved();
  select published_signal_id into s_id from signal_candidates where id = c_id;
  assert s_id is not null, 'publisher must create a signal';

  -- 5. Backdate published_at in this rolled-back tx and replace the last 2 bars with replay outcome candles (-2h, -1h)
  -- the tracker starts at the candle that opens when the signal candle closes: signal candle 3h ago, entry candle 2h ago, target candle 1h ago
  update signal_candidates set candle_open_time = date_trunc('hour', now()) - interval '3 hours' where id = c_id;
  update signals set published_at = date_trunc('hour', now()) - interval '175 minutes' where id = s_id;
  delete from candles where asset_id = a and timeframe = '1h' and open_time >= date_trunc('hour', now()) - interval '2 hours';
  select * into sig from signals where id = s_id;
  perform upsert_candles(a, '1h', 'replay', jsonb_build_array(
    jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', sig.entry_price, 'h', sig.entry_price + 0.1, 'l', sig.entry_price - 0.1, 'c', sig.entry_price, 'v', 10),
    jsonb_build_object('t', to_char((date_trunc('hour', now()) - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', sig.entry_price, 'h', sig.tp3 + 0.5, 'l', sig.entry_price, 'c', sig.tp3, 'v', 10)
  ));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'replay' and is_final and open_time + interval '1 hour' <= now();

  -- 6. Outcome worker
  perform track_outcomes();
  select * into sig from signals where id = s_id;
  assert sig.status = 'tp3_hit' and sig.highest_tp = 3 and sig.result_r = 3.00,
    'replay signal must close at tp3_hit +3R, got ' || sig.status || ' r=' || coalesce(sig.result_r::text, 'null');

  select count(*) into ev_count from signal_events where signal_id = s_id;
  assert ev_count = 5, 'expected 5 events (published, entry_reached, tp1, tp2, tp3), got ' || ev_count;
end $$;
