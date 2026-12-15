-- test: sharp move thresholds, crypto percentage wording, and non-crypto no-number wording
do $$
declare
  c_id uuid; f_id uuid;
  t_now timestamptz := date_trunc('hour', now());
  i int; rows jsonb; al record;
begin
  select id into c_id from assets where symbol = 'DOGE/USDT';
  select id into f_id from assets where symbol = 'EUR/USD';
  -- Ensure market_open_at is true for forex by testing at a Wednesday 15:00 UTC if now is weekend:
  t_now := '2026-11-25 15:00:00+00'::timestamptz;

  update assets set is_stale = true where id not in (c_id, f_id);
  update assets set is_stale = false where id in (c_id, f_id);
  update signals set status = 'stopped', closed_at = now() where asset_id in (c_id, f_id) and status in ('active', 'tp1_hit', 'tp2_hit');
  delete from market_alerts;
  delete from candles where asset_id in (c_id, f_id) and timeframe = '1h';

  -- Build 15 baseline 1h candles with ATR ~ 1.0 around 100 for DOGE/USDT, then below-threshold (+1.0, < 2*ATR)
  rows := '[]'::jsonb;
  for i in 1..15 loop
    rows := rows || jsonb_build_object('t', to_char((t_now - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 100, 'h', 100.5, 'l', 99.5, 'c', 100, 'v', 10);
  end loop;
  -- Below threshold: +1.0 (1 ATR < 2 ATR, and 1% < 4% min)
  rows := rows || jsonb_build_object('t', to_char((t_now - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100, 'h', 101.2, 'l', 99.8, 'c', 101.0, 'v', 10);
  perform upsert_candles(c_id, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = c_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_now) = 0, 'below threshold must not alert';

  -- Above threshold: -5.0 (-5% >= 4%, and 5 ATR >= 3 ATR major)
  delete from candles where asset_id = c_id and timeframe = '1h' and open_time = t_now - interval '1 hour';
  perform upsert_candles(c_id, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t_now - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 100, 'h', 100, 'l', 94.5, 'c', 95.0, 'v', 20)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = c_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_now) = 1, 'crypto major move must alert';
  select * into al from market_alerts where asset_id = c_id;
  assert al.severity = 'major' and al.headline ~ '5\.0%' and al.body like '%No signal yet%',
    'crypto alert wording wrong: ' || al.headline || ' / ' || al.body;

  -- Dedupe: running again for same hour produces 0 new alerts
  assert detect_move_alerts(t_now) = 0, 'dedupe must block duplicate alert for same hour';

  -- Non-crypto (forex): ATR ~ 0.002 around 1.000, move -0.010 (-1.0% >= 0.8%, 5 ATR >= 3 ATR) -> NO NUMBERS OR PRICES IN TEXT
  rows := '[]'::jsonb;
  for i in 1..15 loop
    rows := rows || jsonb_build_object('t', to_char((t_now - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 1.000, 'h', 1.001, 'l', 0.999, 'c', 1.000, 'v', 10);
  end loop;
  rows := rows || jsonb_build_object('t', to_char((t_now - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 1.000, 'h', 1.000, 'l', 0.989, 'c', 0.990, 'v', 10);
  perform upsert_candles(f_id, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = f_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_now) = 1, 'forex major move must alert';
  select * into al from market_alerts where asset_id = f_id;
  assert al.headline !~ '[0-9]' and al.body !~ '[0-9]',
    'non-crypto alert must contain zero numbers: ' || al.headline || ' / ' || al.body;
end $$;

-- test: stale asset, closed market, cooldown, and broad-move grouping
do $$
declare
  s_id uuid; c1 uuid; c2 uuid; c3 uuid;
  t_open timestamptz := '2026-11-18 16:00:00+00'::timestamptz;
  t_closed timestamptz := '2026-11-21 16:00:00+00'::timestamptz; -- Saturday
  i int; rows jsonb;
begin
  select id into s_id from assets where symbol = 'AAPL';
  select id into c1 from assets where symbol = 'BTC/USDT';
  select id into c2 from assets where symbol = 'ETH/USDT';
  select id into c3 from assets where symbol = 'SOL/USDT';
  delete from market_alerts;

  -- Stale stock asset is skipped even when market is open
  update assets set is_stale = true where id = s_id;
  delete from candles where asset_id = s_id and timeframe = '1h';
  rows := '[]'::jsonb;
  for i in 1..15 loop
    rows := rows || jsonb_build_object('t', to_char((t_open - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 100, 'h', 100.5, 'l', 99.5, 'c', 100, 'v', 10);
  end loop;
  rows := rows || jsonb_build_object('t', to_char((t_open - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100, 'h', 100, 'l', 95, 'c', 95, 'v', 10);
  perform upsert_candles(s_id, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = s_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_open) = 0, 'stale asset must not alert';

  -- Market closed on Saturday skips stock even when not stale
  update assets set is_stale = false where id = s_id;
  assert detect_move_alerts(t_closed) = 0, 'closed market must not alert';
  delete from candles where asset_id = s_id and timeframe = '1h';

  -- Grouping: 3 crypto assets dropping sharply in the same hour produce 1 broad_move alert
  update assets set is_stale = false where id in (c1, c2, c3);
  delete from candles where asset_id in (c1, c2, c3) and timeframe = '1h';
  foreach s_id in array array[c1, c2, c3] loop
    rows := '[]'::jsonb;
    for i in 1..15 loop
      rows := rows || jsonb_build_object('t', to_char((t_open - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'o', 100, 'h', 100.5, 'l', 99.5, 'c', 100, 'v', 10);
    end loop;
    rows := rows || jsonb_build_object('t', to_char((t_open - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 100, 'h', 100, 'l', 95, 'c', 95, 'v', 10);
    perform upsert_candles(s_id, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = s_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  end loop;
  assert detect_move_alerts(t_open) = 1, '3 crypto drops must group into 1 broad alert';
  assert (select kind = 'broad_move' and headline like 'Broad crypto sell-off%' from market_alerts limit 1), 'grouped headline check';

  -- Cooldown: 2 hours later, a notable move on c1 is blocked by cooldown
  delete from market_alerts;
  insert into market_alerts (asset_id, asset_class, kind, severity, headline, dedupe_key, created_at)
  values (c1, 'crypto', 'sharp_move', 'major', 'prior', 'cd-test', t_open - interval '1 hour');
  delete from candles where asset_id in (c2, c3) and timeframe = '1h';
  perform upsert_candles(c1, '1h', 'test', jsonb_build_array(
    jsonb_build_object('t', to_char((t_open) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 95, 'h', 100, 'l', 95, 'c', 99.5, 'v', 10)));
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = c1 and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_open + interval '1 hour') = 0, 'cooldown must block repeat alert within 6h';
end $$;

-- test: news link attaches article within 2-hour window with "Reported around the same time", ignores older articles
do $$
declare
  c_id uuid; a1 uuid; a2 uuid;
  t_now timestamptz := '2026-11-18 16:00:00+00'::timestamptz;
  i int; rows jsonb; al record;
begin
  select id into c_id from assets where symbol = 'DOGE/USDT';
  update assets set is_stale = false where id = c_id;
  delete from market_alerts;
  delete from candles where asset_id = c_id and timeframe = '1h';

  insert into news_articles (title, url, category, source_name, published_at, is_sample)
  values ('Old DOGE story', 'https://example.com/old-doge', 'Crypto', 'CoinWire', t_now - interval '5 hours', false) returning id into a1;
  insert into news_articles (title, url, category, source_name, published_at, is_sample)
  values ('Fresh DOGE story', 'https://example.com/fresh-doge', 'Crypto', 'CoinWire', t_now - interval '30 minutes', false) returning id into a2;
  insert into news_article_assets (article_id, asset_id) values (a1, c_id), (a2, c_id);

  rows := '[]'::jsonb;
  for i in 1..15 loop
    rows := rows || jsonb_build_object('t', to_char((t_now - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 100, 'h', 100.5, 'l', 99.5, 'c', 100, 'v', 10);
  end loop;
  rows := rows || jsonb_build_object('t', to_char((t_now - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 100, 'h', 106, 'l', 100, 'c', 105.5, 'v', 10);
  perform upsert_candles(c_id, '1h', 'test', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = c_id and timeframe = '1h' and source = 'test' and is_final and open_time + interval '1 hour' <= now();
  assert detect_move_alerts(t_now) = 1, 'alert expected';
  select * into al from market_alerts where asset_id = c_id;
  assert al.article_id = a2 and al.body like 'Reported around the same time: Fresh DOGE story.%',
    'expected fresh article linked, got: ' || al.body;
end $$;

-- test: economic event DST conversion (08:30 NY = 13:30 UTC winter, 12:30 UTC summer), 60-min lead, impact filter, expiry
do $$
declare
  ev_high uuid; ev_med uuid;
  al record;
begin
  delete from market_alerts;
  -- Winter (EST = UTC-5): 2027-01-15 08:30 NY = 13:30 UTC
  insert into economic_events (name, country, impact, local_date, local_time, local_tz, scheduled_at_utc, source_url, affected_classes)
  values ('Test Winter CPI', 'US', 'high', '2027-01-15', '08:30', 'America/New_York', now(), 'https://www.bls.gov', array['forex','index']::asset_class[])
  returning id into ev_high;
  assert (select scheduled_at_utc = '2027-01-15 13:30:00+00'::timestamptz from economic_events where id = ev_high), 'winter 08:30 NY must be 13:30 UTC';

  -- Summer (EDT = UTC-4): 2027-07-15 08:30 NY = 12:30 UTC
  insert into economic_events (name, country, impact, local_date, local_time, local_tz, scheduled_at_utc, source_url, affected_classes)
  values ('Test Summer CPI', 'US', 'medium', '2027-07-15', '08:30', 'America/New_York', now(), 'https://www.bls.gov', array['forex']::asset_class[])
  returning id into ev_med;
  assert (select scheduled_at_utc = '2027-07-15 12:30:00+00'::timestamptz from economic_events where id = ev_med), 'summer 08:30 NY must be 12:30 UTC';

  -- 90 minutes before winter event: no alert yet
  assert detect_event_alerts('2027-01-15 12:00:00+00'::timestamptz) = 0, 'too early for 60-min lead';
  -- 45 minutes before winter event: 1 alert created, expires at event + 30 min
  assert detect_event_alerts('2027-01-15 12:45:00+00'::timestamptz) = 1, 'high-impact alert expected within 60 min';
  select * into al from market_alerts where event_id = ev_high;
  assert al.expires_at = '2027-01-15 14:00:00+00'::timestamptz, 'expiry must be event + 30m';
  -- Medium-impact event within 60 min: no alert
  assert detect_event_alerts('2027-07-15 11:45:00+00'::timestamptz) = 0, 'medium-impact event must not alert';
end $$;

-- test: end-to-end alert replay feeds historical candles and queues pending notification_log rows
do $$
declare
  c_id uuid; u_id uuid; rows jsonb := '[]'::jsonb; i int;
  t_now timestamptz := '2026-11-18 18:00:00+00'::timestamptz;
begin
  select id into c_id from assets where symbol = 'ADA/USDT';
  select id into u_id from auth.users limit 1;
  if u_id is not null then
    insert into user_markets (user_id, asset_class) values (u_id, 'crypto') on conflict do nothing;
    insert into notification_settings (user_id, market_alerts) values (u_id, true)
      on conflict (user_id) do update set market_alerts = true;
  end if;
  update assets set is_stale = false where id = c_id;
  delete from market_alerts;
  delete from candles where asset_id = c_id and timeframe = '1h';

  for i in 1..15 loop
    rows := rows || jsonb_build_object('t', to_char((t_now - (17 - i) * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'o', 1.0, 'h', 1.01, 'l', 0.99, 'c', 1.0, 'v', 100);
  end loop;
  rows := rows || jsonb_build_object('t', to_char((t_now - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', 1.0, 'h', 1.0, 'l', 0.90, 'c', 0.91, 'v', 500);
  perform upsert_candles(c_id, '1h', 'replay', rows);
  update candles set validated_close_at = open_time + interval '1 hour', response_arrived_at = now()
    where asset_id = c_id and timeframe = '1h' and source = 'replay' and is_final and open_time + interval '1 hour' <= now();

  assert run_alert_detector(t_now) >= 1, 'replay detector must produce at least 1 alert';
  if u_id is not null then
    assert (select count(*) from notification_log where kind = 'market_alert' and status = 'pending') >= 1,
      'pending notification_log row must be queued';
  end if;
end $$;
