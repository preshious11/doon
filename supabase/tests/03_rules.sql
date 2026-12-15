-- test: EMA and ATR calculations
do $$
declare e numeric[]; a numeric;
begin
  e := ema_series(array[1,2,3,4,5,6]::numeric[], 3);
  assert e[1] is null and e[2] is null and e[3] = 2, 'EMA seeds with the simple average';
  assert round(e[4], 4) = 3.0, 'EMA step: ' || e[4];
  a := atr_last(array[2,3,4,5]::numeric[], array[1,2,3,4]::numeric[], array[1.5,2.5,3.5,4.5]::numeric[], 2);
  assert a = 1.5, 'ATR of constant true range 1.5: ' || a;
  assert atr_last(array[1,2]::numeric[], array[1,2]::numeric[], array[1,2]::numeric[], 14) is null, 'ATR needs enough bars';
end $$;

-- test: levels are 1.5 ATR for the stop and 1R, 2R and 3R for the targets, on the correct side
do $$
declare b rule_signal; s rule_signal;
begin
  b := build_levels('buy', 100, 2); s := build_levels('sell', 100, 2);
  assert b.stop = 97 and b.tp1 = 103 and b.tp2 = 106 and b.tp3 = 109, 'buy levels';
  assert s.stop = 103 and s.tp1 = 97 and s.tp2 = 94 and s.tp3 = 91, 'sell levels';
end $$;

-- test: EMA crossover fires a buy after a long fall followed by a strong rise, and nothing in a flat market
do $$
declare h numeric[]; l numeric[]; c numeric[]; i int; px numeric; sig rule_signal; fired int := 0; n int;
begin
  -- 70 flat bars, then a steady climb; scan every prefix and count how many fire a buy.
  for i in 1..140 loop
    px := case when i <= 70 then 100 - i * 0.2 else 86 + (i - 70) * 0.5 end;
    c := c || px; h := h || (px + 0.3); l := l || (px - 0.3);
  end loop;
  for n in 71..140 loop
    sig := rule_ema_cross(h[1:n], l[1:n], c[1:n], '1-hour');
    if sig.direction = 'buy' then fired := fired + 1; assert sig.stop < sig.entry and sig.tp1 > sig.entry, 'buy levels on the right side'; end if;
    assert sig.direction is distinct from 'sell', 'no sell during a rise';
  end loop;
  assert fired = 1, 'exactly one crossover buy expected, got ' || fired;
  c := null; h := null; l := null;
  for i in 1..140 loop c := c || 100::numeric; h := h || 100.1::numeric; l := l || 99.9::numeric; end loop;
  assert (rule_ema_cross(h, l, c, '1-hour')).direction is null, 'flat market gives no signal';
end $$;

-- test: EMA crossover fires a sell in a falling market
do $$
declare h numeric[]; l numeric[]; c numeric[]; i int; px numeric; sig rule_signal; fired int := 0; n int;
begin
  for i in 1..140 loop
    px := case when i <= 70 then 100 + i * 0.2 else 114 - (i - 70) * 0.5 end;
    c := c || px; h := h || (px + 0.3); l := l || (px - 0.3);
  end loop;
  for n in 71..140 loop
    sig := rule_ema_cross(h[1:n], l[1:n], c[1:n], '1-hour');
    if sig.direction = 'sell' then fired := fired + 1; assert sig.stop > sig.entry and sig.tp1 < sig.entry, 'sell levels on the right side'; end if;
  end loop;
  assert fired = 1, 'exactly one crossover sell expected, got ' || fired;
end $$;

-- test: breakout fires only on the first close beyond the 20-candle range
do $$
declare h numeric[]; l numeric[]; c numeric[]; i int; sig rule_signal;
begin
  for i in 1..40 loop c := c || (100 + (i % 3) * 0.1); h := h || (100.5 + (i % 3) * 0.1); l := l || (99.5 + (i % 3) * 0.1); end loop;
  -- Candle 41 closes above every earlier high.
  c := c || 101.2::numeric; h := h || 101.4::numeric; l := l || 100.4::numeric;
  sig := rule_breakout(h, l, c, '1-hour');
  assert sig.direction = 'buy' and sig.entry = 101.2 and sig.stop < sig.entry, 'breakout buy expected';
  -- A second candle that stays inside the breakout bar's high is not a fresh breakout.
  c := c || 101.3::numeric; h := h || 101.35::numeric; l := l || 101.0::numeric;
  assert (rule_breakout(h, l, c, '1-hour')).direction is null, 'a continuation is not a new breakout';
end $$;

-- test: an exhaustion bar wider than 3 ATR is ignored
do $$
declare h numeric[]; l numeric[]; c numeric[]; i int;
begin
  for i in 1..40 loop c := c || 100::numeric; h := h || 100.5::numeric; l := l || 99.5::numeric; end loop;
  c := c || 110::numeric; h := h || 111::numeric; l := l || 99::numeric;
  assert (rule_breakout(h, l, c, '1-hour')).direction is null, 'huge bar must not trigger';
end $$;

-- test: the collector evaluates each final candle once and writes candidates idempotently
do $$
declare a uuid; first_count int; second_count int; t0 timestamptz := date_trunc('hour', now()) - interval '240 hours'; i int; px numeric; rows jsonb := '[]'::jsonb;
begin
  select id into a from assets where symbol = 'ADA/USDT';
  delete from candles where asset_id = a and timeframe = '1h';
  delete from signal_candidates where asset_id = a;
  delete from rule_runs where asset_id = a;
  update assets set is_stale = false where id = a;
  -- A falling market then a rise gives a crossover on the final bar.
  for i in 0..239 loop
    px := case when i < 120 then 100 - i * 0.2 else 76 + (i - 120) * 0.5 end;
    rows := rows || jsonb_build_object('t', to_char((t0 + i * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'o', px, 'h', px + 0.3, 'l', px - 0.3, 'c', px, 'v', 1);
  end loop;
  perform upsert_candles(a, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = a and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  perform collect_candidates();
  select count(*) into first_count from signal_candidates where asset_id = a;
  perform collect_candidates();
  select count(*) into second_count from signal_candidates where asset_id = a;
  assert first_count = second_count, 'a second collection must add nothing';
  assert (select count(*) from rule_runs where asset_id = a and timeframe = '1h') = 1, 'candle evaluated once';
end $$;
