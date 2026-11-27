-- Quality gates (standard practice) and admin performance analytics.
--   * Signals must agree with the 200-period trend; breakouts also need volume and a strong close.
--   * One open signal per asset, a cooldown after each signal, and limits per market per day.
--   * An admin-only view records how every signal performed (TP1, TP2, TP3) by market, asset, rule and timeframe.
--   * Pushes about NEW setups are limited per person per market per day; entry and target alerts are not.
CREATE OR REPLACE FUNCTION public.vet_candidate(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c signal_candidates;
  a assets;
  risk numeric; rr numeric; stop_atr numeric; latest numeric; active_n int; class_dir_n int; class_hour_n int; class_day_n int;
BEGIN
  SELECT * INTO c FROM signal_candidates WHERE id = p_id;
  SELECT * INTO a FROM assets WHERE id = c.asset_id;
  IF a.id IS NULL THEN RETURN 'asset not found'; END IF;
  IF now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) THEN
    RETURN 'candidate is too old: its candle closed more than ' || vet_setting('max_candidate_age_bars', a.asset_class) || ' bars ago';
  END IF;
  IF a.is_stale THEN RETURN 'asset data is stale: ' || coalesce(a.stale_reason, 'unknown'); END IF;
  IF NOT market_open_at(a.asset_class::text, a.kind, now()) THEN RETURN 'market is closed'; END IF;

  risk := abs(c.entry_price - c.stop_loss);
  IF risk = 0 THEN RETURN 'stop loss equals entry'; END IF;
  rr := abs(c.tp2 - c.entry_price) / risk;
  IF rr < vet_setting('min_reward_to_risk_tp2', a.asset_class) THEN
    RETURN 'reward to risk at TP2 is ' || round(rr, 2) || ', below the minimum ' || vet_setting('min_reward_to_risk_tp2', a.asset_class);
  END IF;
  stop_atr := risk / nullif(c.atr, 0);
  IF stop_atr IS NULL OR stop_atr < vet_setting('min_stop_atr', a.asset_class) OR stop_atr > vet_setting('max_stop_atr', a.asset_class) THEN
    RETURN 'stop distance is ' || coalesce(round(stop_atr, 2)::text, 'unknown') || ' ATR, outside the allowed range';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signals s
    WHERE s.asset_id = c.asset_id
      AND NOT s.is_sample
      AND s.status IN ('active', 'tp1_hit', 'tp2_hit')
  ) THEN
    RETURN 'this asset already has an open signal';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signals s
    WHERE s.asset_id = c.asset_id
      AND NOT s.is_sample
      AND s.published_at > now() - make_interval(hours => vet_setting('cooldown_hours', a.asset_class)::int)
  ) THEN
    RETURN 'asset is in its cooldown period after its last signal';
  END IF;

  SELECT count(*) INTO active_n FROM signals s WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit');
  IF active_n >= vet_setting('max_active_signals', a.asset_class) THEN
    RETURN 'the maximum number of active signals is reached';
  END IF;

  SELECT count(*) INTO class_dir_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit')
    AND sa.asset_class = a.asset_class AND s.direction = c.direction;
  IF class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) THEN
    RETURN 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached (' || class_dir_n || ')';
  END IF;

  SELECT count(*) INTO class_hour_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND sa.asset_class = a.asset_class
    AND s.published_at >= date_trunc('hour', now());
  IF class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) THEN
    RETURN 'max new published signals per hour for ' || a.asset_class || ' reached (' || class_hour_n || ')';
  END IF;
SELECT count(*) INTO class_day_n  FROM signals s JOIN assets sa ON sa.id = s.asset_id  WHERE NOT s.is_sample AND sa.asset_class = a.asset_class    AND s.published_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';  IF class_day_n >= vet_setting('max_published_per_class_day', a.asset_class) THEN    RETURN 'daily limit of new ' || a.asset_class || ' signals reached (' || class_day_n || ')';  END IF;

  SELECT close INTO latest FROM candles WHERE asset_id = c.asset_id AND timeframe = c.timeframe AND is_final ORDER BY open_time DESC LIMIT 1;
  IF latest IS NOT NULL AND abs(latest - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr THEN
    RETURN 'price has moved more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signal_candidates o
    WHERE o.asset_id = c.asset_id
      AND o.timeframe = c.timeframe
      AND o.id <> c.id
      AND o.vetted_at IS NOT NULL
      AND o.status IN ('pending', 'accepted')
      AND o.published_signal_id IS NULL
  ) THEN
    RETURN 'another candidate on this asset and timeframe is already waiting for review';
  END IF;

  RETURN NULL;
END $$;

-- 1. Limits. The earlier "unrestricted" migration set every cap to 500, which let almost every trigger through.
do $$
declare rec record;
begin
  for rec in select * from (values
    ('cooldown_hours', null::asset_class, 12),
    ('max_active_signals', null, 120),
    ('max_active_per_class_dir', null, 15),
    ('max_published_per_class_hour', null, 3),
    ('max_published_per_class_day', null, 8),
    ('max_published_per_class_day', 'crypto', 12),
    ('max_published_per_class_day', 'index', 4),
    ('max_published_per_class_day', 'commodity', 4)
  ) as t(k, cls, val) loop
    update vetting_settings set value = rec.val::text where key = rec.k and asset_class is not distinct from rec.cls;
    if not found then insert into vetting_settings (key, asset_class, value) values (rec.k, rec.cls, rec.val::text); end if;
  end loop;
end $$;

-- 2. Confirmation gate applied to every rule trigger.
create function passes_confirmation(p_rule text, p_side direction, h numeric[], l numeric[], c numeric[], v numeric[]) returns boolean
language plpgsql immutable as $$
declare n int := coalesce(array_length(c, 1), 0); e200 numeric[]; e50 numeric[]; avgv numeric; pos numeric;
begin
  if n < 205 then return false; end if;
  e200 := ema_series(c, 200);
  e50 := ema_series(c, 50);
  if p_side = 'buy' and not (c[n] > e200[n] and e50[n] > e50[n - 10]) then return false; end if;
  if p_side = 'sell' and not (c[n] < e200[n] and e50[n] < e50[n - 10]) then return false; end if;
  if p_rule = 'breakout' then
    select avg(x) into avgv from unnest(v[n - 20:n - 1]) x;
    if avgv is null or avgv <= 0 or v[n] is null or v[n] < 1.5 * avgv then return false; end if;
    pos := (c[n] - l[n]) / nullif(h[n] - l[n], 0);
    if pos is null then return false; end if;
    if p_side = 'buy' and pos < 0.7 then return false; end if;
    if p_side = 'sell' and pos > 0.3 then return false; end if;
  end if;
  return true;
end $$;

create or replace function collect_candidates() returns int
language plpgsql security definer set search_path = public as $$
declare
  a record; tf timeframe; newest timestamptz; opens timestamptz[];
  h numeric[]; l numeric[]; c numeric[]; v numeric[]; found rule_signal; rule_name text; made int := 0; src uuid; dp int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for a in select id, price_decimals from assets where is_active and not is_stale and quote_provider in ('binance', 'twelvedata') loop
    foreach tf in array array['1h', '4h', '1d']::timeframe[] loop
      select max(open_time) into newest from candles where asset_id = a.id and timeframe = tf and is_final;
      continue when newest is null or exists (select 1 from rule_runs r where r.asset_id = a.id and r.timeframe = tf and r.candle_open_time = newest);
      select array_agg(x.open_time order by x.open_time), array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time),
             array_agg(x.close order by x.open_time), array_agg(x.volume order by x.open_time)
      into opens, h, l, c, v
      from (select open_time, high, low, close, volume from candles where asset_id = a.id and timeframe = tf and is_final order by open_time desc limit 250) x;
      dp := a.price_decimals + 2;
      foreach rule_name in array array['ema_cross', 'breakout'] loop
        found := case rule_name when 'ema_cross' then rule_ema_cross(h, l, c, timeframe_label(tf)) else rule_breakout(h, l, c, timeframe_label(tf)) end;
        continue when found.direction is null;
        continue when not passes_confirmation(rule_name, found.direction, h, l, c, v);
        insert into signal_candidates (source_id, asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, source_ref, rule,
                                       candle_open_time, atr, rationale, rationale_beginner)
        values (src, a.id, found.direction, round(found.entry, dp), round(found.stop, dp), round(found.tp1, dp), round(found.tp2, dp), round(found.tp3, dp),
                tf, rule_name || ' ' || newest, rule_name, newest, found.atr, found.rationale, found.rationale_beginner)
        on conflict do nothing;
        made := made + 1;
      end loop;
      insert into rule_runs (asset_id, timeframe, candle_open_time) values (a.id, tf, newest) on conflict do nothing;
    end loop;
  end loop;
  delete from rule_runs where ran_at < now() - interval '7 days';
  return made;
end $$;
revoke all on function collect_candidates() from public, anon, authenticated;
revoke all on function passes_confirmation(text, direction, numeric[], numeric[], numeric[], numeric[]) from public, anon, authenticated;

-- 3. Admin analytics: every real signal ever published, sliced by market, asset, rule, timeframe and direction.
--    Not exposed to the app.
create view signal_performance as
  with base as (
    select a.asset_class::text as asset_class, a.symbol, s.direction::text as direction, s.timeframe::text as timeframe,
           coalesce(s.rule, 'unknown') as rule, s.status::text as status, s.highest_tp, s.result_r,
           s.entry_reached_at, s.closed_at
    from signals s join assets a on a.id = s.asset_id
    where not s.is_sample
  )
  select coalesce(asset_class, 'ALL') as asset_class, coalesce(symbol, 'ALL') as symbol, coalesce(rule, 'ALL') as rule,
         coalesce(timeframe, 'ALL') as timeframe, coalesce(direction, 'ALL') as direction,
         count(*) as published,
         count(*) filter (where entry_reached_at is not null) as entered,
         count(*) filter (where status = 'cancelled') as cancelled_before_entry,
         count(*) filter (where status = 'active' and entry_reached_at is null) as waiting_for_entry,
         count(*) filter (where highest_tp >= 1 or status = 'tp3_hit') as reached_tp1,
         count(*) filter (where highest_tp >= 2 or status = 'tp3_hit') as reached_tp2,
         count(*) filter (where highest_tp >= 3 or status = 'tp3_hit') as reached_tp3,
         count(*) filter (where status = 'stopped' and highest_tp = 0) as stopped_out,
         count(*) filter (where status = 'expired') as expired,
         round(count(*) filter (where highest_tp >= 1 or status = 'tp3_hit')::numeric
               / nullif(count(*) filter (where entry_reached_at is not null and status in ('tp3_hit', 'stopped', 'expired')), 0) * 100, 1) as tp1_rate_pct,
         round(coalesce(sum(result_r) filter (where entry_reached_at is not null), 0), 2) as net_r,
         round(avg(result_r) filter (where entry_reached_at is not null), 2) as avg_r,
         round((avg(extract(epoch from (closed_at - entry_reached_at)) / 3600) filter (where closed_at is not null and entry_reached_at is not null))::numeric, 1) as avg_hours_in_trade
  from base
  group by grouping sets (
    (), (asset_class), (asset_class, symbol), (rule), (timeframe), (direction),
    (asset_class, rule), (asset_class, timeframe), (asset_class, rule, timeframe), (asset_class, symbol, rule, timeframe, direction)
  );
revoke all on signal_performance from public, anon, authenticated;

-- 4. Pushes about NEW setups are limited per person per market per day; follow-ups are never limited by it.
insert into alert_settings (key, value, asset_class, description) values
  ('daily_new_setup_pushes', '5', null, 'New-setup pushes per person per market per UTC day'),
  ('daily_new_setup_pushes', '3', 'stock', 'New-setup pushes per person per market per UTC day'),
  ('daily_new_setup_pushes', '2', 'index', 'New-setup pushes per person per market per UTC day'),
  ('daily_new_setup_pushes', '2', 'commodity', 'New-setup pushes per person per market per UTC day')
on conflict (key, asset_class) do nothing;

-- 5. New-setup push limit per market.
create or replace function queue_signal_event_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sig signals;
  sym text;
  dec int;
  cls asset_class;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 300);
  setup_cap int;
  nkind notification_kind;
  ntitle text;
  nbody text;
  payload jsonb;
  side text;
  levels text;
begin
  select * into sig from signals where id = new.signal_id;
  if not found or sig.is_sample then return new; end if;

  select symbol, coalesce(price_decimals, 2), asset_class into sym, dec, cls from assets where id = sig.asset_id;
  setup_cap := coalesce(alert_setting('daily_new_setup_pushes', cls)::int, 5);
  side := initcap(sig.direction::text);
  levels := 'Entry ' || round(sig.entry_price::numeric, dec)::text
    || ' · Stop ' || round(sig.stop_loss::numeric, dec)::text
    || ' · TP1 ' || round(sig.tp1::numeric, dec)::text;

  if new.kind = 'published' then
    nkind := 'new_signal';
    ntitle := 'New ' || side || ' setup: ' || sym;
    nbody := levels || '. We will alert you when price reaches the entry.';
  elsif new.kind = 'entry_reached' then
    nkind := 'new_signal';
    ntitle := 'Entry reached: ' || sym || ' ' || side;
    nbody := 'Price is at the entry. ' || levels || '.';
  elsif new.kind in ('tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired') then
    nkind := 'signal_update';
    ntitle := case new.kind
      when 'tp1_hit' then sym || ' hit TP1'
      when 'tp2_hit' then sym || ' hit TP2'
      when 'tp3_hit' then sym || ' hit TP3'
      when 'stopped' then sym || ' stopped out'
      else sym || ' expired'
    end;
    nbody := case new.kind
      when 'tp1_hit' then 'Consider moving your stop to entry.'
      when 'tp2_hit' then 'Second target reached.'
      when 'tp3_hit' then 'All targets reached.'
      when 'stopped' then 'Signal closed at stop loss.'
      else 'Signal expired.'
    end;
  else
    return new;
  end if;

  payload := jsonb_build_object('pathname', '/signal/[id]', 'params', jsonb_build_object('id', sig.id));

  insert into notification_log (user_id, kind, ref_id, status, title, body, data)
  select um.user_id, nkind, sig.id, 'pending', ntitle, nbody, payload
  from user_markets um
  join notification_settings ns on ns.user_id = um.user_id
  where um.asset_class = cls
    and ((nkind = 'new_signal' and ns.new_signals) or (nkind = 'signal_update' and ns.signal_updates))
    and (
      new.kind = 'published'
      or exists (select 1 from notification_log p where p.user_id = um.user_id and p.ref_id = sig.id and p.status in ('pending', 'sent'))
    )
    and (
      select count(*) from notification_log nl
      where nl.user_id = um.user_id
        and nl.status in ('pending', 'sent')
        and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    ) < cap
    and (
      new.kind <> 'published'
      or (
        select count(*) from notification_log nl
        join signals ns2 on ns2.id = nl.ref_id
        join assets na on na.id = ns2.asset_id
        where nl.user_id = um.user_id and nl.title like 'New %' and na.asset_class = cls
          and nl.status in ('pending', 'sent')
          and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
      ) < setup_cap
    );

  return new;
end $$;

revoke all on function queue_signal_event_notifications() from public, anon, authenticated;
