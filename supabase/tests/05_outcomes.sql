-- test: candle outcome logic for a buy
do $$
declare o jsonb;
begin
  o := candle_outcome('buy', 100, 97, 103, 106, 109, false, 0, 99, 98);
  assert not (o ->> 'entered')::boolean and not (o ->> 'cancelled')::boolean, 'nothing happens below entry';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, false, 0, 101, 99);
  assert (o ->> 'entry_event')::boolean and not (o ->> 'stopped')::boolean and (o ->> 'tp')::int = 0, 'entry only';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, false, 0, 104, 99);
  assert (o ->> 'entry_event')::boolean and (o ->> 'tp')::int = 0, 'no target on the entry candle';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, false, 0, 101, 96);
  assert (o ->> 'stopped')::boolean and (o ->> 'entry_event')::boolean, 'entry and stop together is a stop';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, false, 0, 105, 101);
  assert (o ->> 'cancelled')::boolean, 'missed entry is cancelled';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, true, 0, 107, 100);
  assert (o ->> 'tp')::int = 2 and not (o ->> 'stopped')::boolean, 'TP2 reached';
  o := candle_outcome('buy', 100, 97, 103, 106, 109, true, 0, 104, 96);
  assert (o ->> 'stopped')::boolean and (o ->> 'note') like '%same candle%', 'same-candle conflict goes to the stop: ' || o::text;
  o := candle_outcome('buy', 100, 97, 103, 106, 109, true, 1, 102, 96);
  assert (o ->> 'stopped')::boolean and (o ->> 'tp')::int = 1, 'stopped after TP1';
end $$;

-- test: candle outcome logic for a sell mirrors the buy
do $$
declare o jsonb;
begin
  o := candle_outcome('sell', 100, 103, 97, 94, 91, true, 0, 101, 93);
  assert (o ->> 'tp')::int = 2, 'sell TP2';
  o := candle_outcome('sell', 100, 103, 97, 94, 91, true, 0, 104, 96);
  assert (o ->> 'stopped')::boolean and (o ->> 'note') like '%same candle%', 'sell same-candle conflict';
  o := candle_outcome('sell', 100, 103, 97, 94, 91, false, 0, 99, 96);
  assert (o ->> 'cancelled')::boolean, 'sell ran to TP1 without entry';
end $$;

-- test: R multiples
do $$ begin
  assert r_multiple('buy', 100, 97, 106) = 2.00, 'buy +2R';
  assert r_multiple('buy', 100, 97, 97) = -1.00, 'buy stop -1R';
  assert r_multiple('sell', 100, 103, 94) = 2.00, 'sell +2R';
  assert r_multiple('sell', 100, 103, 101.5) = -0.50, 'sell -0.5R';
end $$;

-- test: worker walks a buy through entry, TP1, TP2, TP3 and closes at +3R, writing each event once
do $$
declare a uuid; sid uuid; t0 timestamptz := date_trunc('hour', now()) - interval '10 hours'; r record; n int;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, now() + interval '1 day') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 102, 'l', 99.5, 'c', 101),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 103.5, 'l', 100.5, 'c', 103),
    jsonb_build_object('t', to_char((t0 + interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 103, 'h', 106.5, 'l', 102, 'c', 106),
    jsonb_build_object('t', to_char((t0 + interval '3 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 106, 'h', 110, 'l', 105, 'c', 109)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  perform track_outcomes();
  select * into r from signals where id = sid;
  assert r.status = 'tp3_hit' and r.result_r = 3.00 and r.closed_at is not null and r.entry_reached_at is not null,
    'closed at +3R: ' || r.status || ' ' || coalesce(r.result_r::text, 'null');
  select count(*) into n from signal_events where signal_id = sid and kind in ('entry_reached', 'tp1_hit', 'tp2_hit', 'tp3_hit');
  assert n = 4, 'four events exactly once, got ' || n;
end $$;

-- test: worker records a stop first when one candle touches both a target and the stop
do $$
declare a uuid; sid uuid; t0 timestamptz := date_trunc('hour', now()) - interval '10 hours'; r record;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, now() + interval '1 day') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 102, 'l', 99.5, 'c', 101),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 104, 'l', 96, 'c', 100)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  select * into r from signals where id = sid;
  assert r.status = 'stopped' and r.result_r = -1.00, 'stopped at -1R: ' || r.status || ' ' || coalesce(r.result_r::text, 'null');
  assert (select count(*) from signal_events where signal_id = sid and kind = 'tp1_hit') = 0, 'no target recorded';
  assert (select note like '%same candle%' from signal_events where signal_id = sid and kind = 'stopped'), 'conflict noted';
end $$;

-- test: candles before publication are ignored, and a signal that never enters is cancelled at expiry
do $$
declare a uuid; sid uuid; t0 timestamptz := date_trunc('hour', now()) - interval '10 hours'; r record;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, t0 + interval '1 hour') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t0 - interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100, 'h', 110, 'l', 90, 'c', 100),
    jsonb_build_object('t', to_char(t0 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 98, 'h', 99, 'l', 98, 'c', 98.5)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  select * into r from signals where id = sid;
  assert r.status = 'cancelled' and r.result_r is null, 'never entered is cancelled with no result: ' || r.status;
end $$;

-- test: an entered signal that expires is closed at the last close, in R
do $$
declare a uuid; sid uuid; t0 timestamptz := date_trunc('hour', now()) - interval '10 hours'; r record;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, t0 + interval '2 hours') returning id into sid;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100.5, 'h', 101, 'l', 99.5, 'c', 100.5),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 100.5, 'h', 101.5, 'l', 100, 'c', 101.5)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  select * into r from signals where id = sid;
  assert r.status = 'expired' and r.result_r = 0.00, 'expired at 0R: ' || r.status || ' ' || coalesce(r.result_r::text, 'null');
end $$;

-- test: TP1 then stop is a WIN at +1R; TP1 then TP2 then stop is a WIN at +2R
do $$
declare a uuid; s1 uuid; s2 uuid; t0 timestamptz := date_trunc('hour', now()) - interval '10 hours'; r1 record; r2 record;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from candles where asset_id = a and timeframe = '1h';

  -- Signal 1: entry -> TP1 -> stop -> must be WIN at +1R
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'buy', '1h', 100, 97, 103, 106, 109, 'active', false, t0, now() + interval '1 day') returning id into s1;
  perform upsert_candles(a, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 102, 'l', 99.5, 'c', 101),
    jsonb_build_object('t', to_char((t0 + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 101, 'h', 103.5, 'l', 100.5, 'c', 103),
    jsonb_build_object('t', to_char((t0 + interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 103, 'h', 103.2, 'l', 96.5, 'c', 97)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform track_outcomes();
  select * into r1 from signals where id = s1;
  assert r1.status = 'stopped' and r1.highest_tp = 1 and r1.result_r = 1.00,
    'TP1 then stop must be +1R win: ' || r1.status || ' tp=' || r1.highest_tp || ' r=' || coalesce(r1.result_r::text, 'null');

  -- Signal 2: entry -> TP1 -> TP2 -> stop -> must be WIN at +2R
  delete from candles where asset_id = a and timeframe = '4h';
  update signals set status = 'stopped' where id = s1;
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, expires_at)
  values (a, 'sell', '4h', 100, 103, 97, 94, 91, 'active', false, date_trunc('day', t0) - interval '12 hours', now() + interval '1 day') returning id into s2;
  perform upsert_candles(a, '4h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((date_trunc('day', t0) - interval '12 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 99, 'h', 100.5, 'l', 98.5, 'c', 99),
    jsonb_build_object('t', to_char((date_trunc('day', t0) - interval '8 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 99, 'h', 99.5, 'l', 93.5, 'c', 94),
    jsonb_build_object('t', to_char((date_trunc('day', t0) - interval '4 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', 94, 'h', 103.5, 'l', 94, 'c', 103)));
  update candles set validated_close_at = open_time + interval '4 hours', response_arrived_at = now()
    where asset_id = a and timeframe = '4h' and source = 'test' and is_final and open_time + interval '4 hours' <= now();
  perform track_outcomes();
  select * into r2 from signals where id = s2;
  assert r2.status = 'stopped' and r2.highest_tp = 2 and r2.result_r = 2.00,
    'TP2 then stop must be +2R win: ' || r2.status || ' tp=' || r2.highest_tp || ' r=' || coalesce(r2.result_r::text, 'null');
end $$;

-- test: signal_stats_global (the platform-wide view) computes wins, losses, expired, win_rate, net_r and avg_r from real signals only
do $$
declare a1 uuid; a2 uuid; st record;
begin
  select id into a1 from assets where symbol = 'DOGE/USDT';
  select id into a2 from assets where symbol = 'EUR/USD';
  -- Clear any real signals in this rolled-back tx so fixtures are exact
  update signals set is_sample = true where not is_sample;

  -- 1) Stop before TP1 (-1R, loss)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, closed_at)
  values (a1, 'buy', '1h', 100, 97, 103, 'stopped', 0, -1.00, false, now() - interval '1 day');
  -- 2) TP1 then stop (+1R, win)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, closed_at)
  values (a1, 'buy', '4h', 100, 97, 103, 'stopped', 1, 1.00, false, now() - interval '1 day');
  -- 3) TP3 reached (+3R, win)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, highest_tp, result_r, is_sample, closed_at)
  values (a2, 'buy', '1h', 1.10, 1.09, 1.11, 1.12, 1.13, 'tp3_hit', 3, 3.00, false, now() - interval '2 days');
  -- 4) Expired after entry (0R, neither win nor loss)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, closed_at)
  values (a2, 'sell', '1h', 1.10, 1.11, 1.09, 'expired', 0, 0.00, false, now() - interval '2 days');
  -- 5) Cancelled before entry (excluded from stats)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, closed_at)
  values (a1, 'sell', '1h', 100, 103, 97, 'cancelled', 0, null, false, now() - interval '1 day');
  -- 6) Sample signal (excluded from stats)
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, closed_at)
  values (a1, 'buy', '1h', 100, 97, 103, 'tp3_hit', 3, 3.00, true, now() - interval '1 day');

  select * into st from signal_stats_global where period = '7d' and asset_class = 'all' and symbol = 'all';
  assert st.closed_count = 4 and st.wins = 2 and st.losses = 1 and st.expired_count = 1
    and st.win_rate = 66.7 and st.net_r = 3.00 and st.avg_r = 0.75,
    'overall 7d stats mismatch: ' || row_to_json(st)::text;

  select * into st from signal_stats_global where period = '30d' and asset_class = 'forex' and symbol = 'all';
  assert st.closed_count = 2 and st.wins = 1 and st.losses = 0 and st.expired_count = 1 and st.win_rate = 100.0 and st.net_r = 3.00,
    'forex 30d stats mismatch: ' || row_to_json(st)::text;
end $$;

-- test: manual close records the event and the result, and a closed signal cannot be closed again
do $$
declare a uuid; sid uuid; r record;
begin
  select id into a from assets where symbol = 'DOGE/USDT';
  update signals set status = 'cancelled', closed_at = now() where asset_id = a and not is_sample and status in ('active', 'tp1_hit', 'tp2_hit');
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, entry_reached_at)
  values (a, 'sell', '4h', 100, 103, 97, 94, 91, 'active', false, now() - interval '1 hour') returning id into sid;
  perform close_signal_manual(sid, 98, 'tester', 'news risk');
  select * into r from signals where id = sid;
  assert r.status = 'expired' and r.result_r = 0.67, 'manual close result: ' || coalesce(r.result_r::text, 'null');
  assert (select count(*) from signal_events where signal_id = sid and kind = 'manual_closed') = 1, 'event written';
  begin
    perform close_signal_manual(sid, 98, 'tester', 'again');
    assert false, 'closing twice must fail';
  exception when others then
    assert sqlerrm like '%is not open%', sqlerrm;
  end;
end $$;

-- test: a person's record counts only signals published after they joined, in the markets they trade
do $$
declare
  u uuid := gen_random_uuid();
  u_forex uuid := gen_random_uuid();
  u_new uuid := gen_random_uuid();
  a1 uuid; a2 uuid; n int; st record;
begin
  select id into a1 from assets where symbol = 'DOGE/USDT';
  select id into a2 from assets where symbol = 'EUR/USD';
  update signals set is_sample = true where not is_sample;
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'stats-a@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u_forex, 'stats-forex@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u_new, 'stats-b@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  update profiles set created_at = now() - interval '3 days' where id in (u, u_forex);
  update profiles set created_at = now() where id = u_new;
  insert into user_markets (user_id, asset_class) values (u, 'crypto'), (u_forex, 'forex'), (u_new, 'crypto');

  -- Published before u joined: not theirs. Published after, crypto: theirs. Published after, forex: not their market.
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, status, highest_tp, result_r, is_sample, published_at, closed_at)
  values (a1, 'buy', '1h', 100, 97, 103, 'stopped', 0, -1.00, false, now() - interval '5 days', now() - interval '4 days'),
         (a1, 'buy', '4h', 100, 97, 103, 'stopped', 1, 1.00, false, now() - interval '2 days', now() - interval '1 day'),
         (a2, 'buy', '1h', 1.10, 1.09, 1.11, 'stopped', 0, -1.00, false, now() - interval '2 days', now() - interval '1 day');

  assert not has_table_privilege('anon', 'public.signal_stats', 'SELECT'), 'anonymous callers cannot read the view';
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  assert not exists (select from public.signal_stats), 'unaccepted callers see no statistics';
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  select * into st from public.signal_stats where period = 'all' and asset_class = 'all' and symbol = 'all';
  assert st.closed_count = 1 and st.wins = 1 and st.net_r = 1.00, 'crypto account sees only the eligible crypto signal';
  assert not exists (select 1 from public.signal_stats where asset_class = 'forex'), 'crypto account does not see forex statistics';
  assert not exists (select 1 from public.profiles where id = u_forex), 'crypto account cannot read the other profile';
  assert not exists (select 1 from public.user_markets where user_id = u_forex), 'crypto account cannot read the other markets';

  perform set_config('request.jwt.claims', json_build_object('sub', u_forex, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  select * into st from public.signal_stats where period = 'all' and asset_class = 'all' and symbol = 'all';
  assert st.closed_count = 1 and st.losses = 1 and st.net_r = -1.00, 'forex account sees only the eligible forex signal';
  assert not exists (select 1 from public.signal_stats where asset_class = 'crypto'), 'forex account does not see crypto statistics';

  perform set_config('request.jwt.claims', json_build_object('sub', u_new, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  select count(*) into n from signal_stats;
  assert n = 0, 'a brand new user has no statistics, found ' || n || ' rows';

  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from signal_stats;
  assert n = 0, 'no signed-in user means no statistics';
  reset role;
end $$;
