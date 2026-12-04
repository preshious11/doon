-- Fix pass A2, A3, A4, A6, A8: every candidate is re-checked at the moment of publishing, whatever its status says.
-- Settings live in vetting_settings (class-scoped, read with vet_setting), next to the existing vetting limits.

insert into vetting_settings (key, asset_class, value) values
  ('max_publish_delay_fraction', null, '0.25'),   -- publish no later than this share of the timeframe after the candle closed (1h: 15 min, 4h: 60 min, 1d: 6 h)
  ('live_quote_max_age_minutes', null, '15'),
  ('live_quote_max_age_minutes', 'forex', '120'),
  ('live_quote_max_age_minutes', 'stock', '120'),
  ('live_quote_max_age_minutes', 'index', '120'),
  ('live_quote_max_age_minutes', 'commodity', '120'),
  ('max_candle_jump_atr', null, '4'),             -- a candle or close-to-close jump bigger than this many ATR must be confirmed by the next candle before it can be published
  ('max_level_deviation', null, '0.05'),          -- stop must be 1.5 ATR and targets 1R/2R/3R within this fraction
  ('rule_enabled:ema_cross', null, 'true'),       -- kill switches: false stops NEW publishing only
  ('rule_enabled:breakout', null, 'true'),
  ('timeframe_enabled:1h', null, 'true'),
  ('timeframe_enabled:4h', null, 'true'),
  ('timeframe_enabled:1d', null, 'true')
on conflict (key, asset_class) do nothing;

-- Returns null when the candidate may be published, otherwise the reason in plain words.
create or replace function publish_gate(p_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c signal_candidates; a assets;
  risk numeric; dev numeric; frac numeric; jump_k numeric; max_age int;
  closes_at timestamptz; first_after timestamptz;
  hi numeric; lo numeric; live numeric; live_at timestamptz; live_ok boolean;
  prev_close numeric; bar_close numeric; next_close numeric; bar_high numeric; bar_low numeric; ordered boolean; d int;
begin
  select * into c from signal_candidates where id = p_id;
  if not found then return 'candidate not found'; end if;
  select * into a from assets where id = c.asset_id;
  if a.id is null then return 'asset not found'; end if;
  if c.rule is null or c.vetted_at is null or c.reviewed_by is null then return 'candidate was not vetted'; end if;

  if not vet_setting_bool('rule_enabled:' || c.rule) then return 'publishing is switched off for the ' || c.rule || ' rule'; end if;
  if not vet_setting_bool('timeframe_enabled:' || c.timeframe::text) then return 'publishing is switched off for the ' || c.timeframe || ' timeframe'; end if;

  -- Levels: present, positive, on the right side, in order.
  if c.entry_price is null or c.stop_loss is null or c.tp1 is null or c.tp2 is null or c.tp3 is null
     or least(c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3) <= 0 then
    return 'levels are missing or not positive';
  end if;
  ordered := case when c.direction = 'buy'
    then c.stop_loss < c.entry_price and c.entry_price < c.tp1 and c.tp1 < c.tp2 and c.tp2 < c.tp3
    else c.stop_loss > c.entry_price and c.entry_price > c.tp1 and c.tp1 > c.tp2 and c.tp2 > c.tp3 end;
  if not ordered then return 'stop and targets are not in the right order for a ' || c.direction; end if;

  risk := abs(c.entry_price - c.stop_loss);
  if c.atr is null or c.atr <= 0 then return 'no ATR on the candidate'; end if;
  dev := coalesce(vet_setting('max_level_deviation', a.asset_class), 0.05);
  if abs(risk / c.atr - 1.5) / 1.5 > dev
     or abs(abs(c.tp1 - c.entry_price) / risk - 1) > dev
     or abs(abs(c.tp2 - c.entry_price) / risk - 2) > dev
     or abs(abs(c.tp3 - c.entry_price) / risk - 3) > dev then
    return 'levels do not follow the design (1.5 ATR stop, 1R/2R/3R targets); the price is probably too small to store exactly';
  end if;
  if abs(c.tp2 - c.entry_price) / risk < vet_setting('min_reward_to_risk_tp2', a.asset_class) then
    return 'reward to risk at TP2 is below the minimum';
  end if;
  if risk / c.atr < vet_setting('min_stop_atr', a.asset_class) or risk / c.atr > vet_setting('max_stop_atr', a.asset_class) then
    return 'stop distance is outside the allowed range';
  end if;
  d := a.price_decimals;
  if (select count(distinct v) from unnest(array[round(c.entry_price, d), round(c.stop_loss, d), round(c.tp1, d), round(c.tp2, d), round(c.tp3, d)]) v) < 5 then
    return 'levels would show as equal at ' || d || ' decimals';
  end if;

  -- Timing: not too long after the candle closed.
  closes_at := c.candle_open_time + tf_interval(c.timeframe);
  frac := coalesce(vet_setting('max_publish_delay_fraction', a.asset_class), 0.25);
  if now() > closes_at + tf_interval(c.timeframe) * frac then
    return 'too late: the candle closed ' || round(extract(epoch from now() - closes_at) / 60) || ' minutes ago';
  end if;
  if a.is_stale then return 'asset data is stale'; end if;
  if not market_open_at(a.asset_class::text, a.kind, now()) then return 'market is closed'; end if;

  -- Candle quality: a jump is only believed once the next candle has closed near it (quotes and candles come from the same provider, so a quote is not a second source).
  jump_k := coalesce(vet_setting('max_candle_jump_atr', a.asset_class), 4);
  select high, low, close into bar_high, bar_low, bar_close from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and open_time = c.candle_open_time and is_final;
  if bar_close is null then return 'the signal candle is not stored as final'; end if;
  select close into prev_close from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and open_time < c.candle_open_time and is_final order by open_time desc limit 1;

  select lp.price, lp.fetched_at into live, live_at from latest_prices lp where lp.asset_id = c.asset_id and not lp.is_sample and lp.price > 0;
  live_ok := live is not null and live_at >= now() - make_interval(mins => coalesce(vet_setting('live_quote_max_age_minutes', a.asset_class), 15)::int);

  if bar_high - bar_low > jump_k * c.atr or (prev_close is not null and abs(bar_close - prev_close) > jump_k * c.atr) then
    select close into next_close from candles
      where asset_id = c.asset_id and timeframe = c.timeframe and open_time = closes_at and is_final;
    if next_close is null or abs(next_close - bar_close) > c.atr then
      return 'the candle jumped more than ' || jump_k || ' ATR and the next candle has not confirmed it';
    end if;
  end if;
  if not live_ok and a.asset_class <> 'crypto' then
    return 'no recent price to check this signal against';
  end if;

  -- Price since the candle closed: already at the stop or at target 1?
  select max(high), min(low) into hi, lo from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and is_final and open_time >= closes_at;
  if live_ok then hi := greatest(coalesce(hi, live), live); lo := least(coalesce(lo, live), live); end if;
  if hi is not null then
    if c.direction = 'buy' and lo <= c.stop_loss then return 'price has already reached the stop'; end if;
    if c.direction = 'buy' and hi >= c.tp1 then return 'price has already reached target 1'; end if;
    if c.direction = 'sell' and hi >= c.stop_loss then return 'price has already reached the stop'; end if;
    if c.direction = 'sell' and lo <= c.tp1 then return 'price has already reached target 1'; end if;
  end if;
  if live_ok and abs(live - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr then
    return 'the current price is more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  end if;
  return null;
end $$;
revoke all on function publish_gate(uuid) from public, anon, authenticated;
grant execute on function publish_gate(uuid) to service_role;

create or replace function publish_approved() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
  class_dir_n int; class_hour_n int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for c in select * from signal_candidates where status = 'accepted' and published_signal_id is null order by reviewed_at loop
    select * into a from assets where id = c.asset_id;
    why := publish_gate(c.id);
    if why is null then
      if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
        why := 'an active signal already exists on this asset';
      else
        select count(*) into class_dir_n from signals s join assets sa on sa.id = s.asset_id
        where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
          and sa.asset_class = a.asset_class and s.direction = c.direction;
        if class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
          why := 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached';
        else
          select count(*) into class_hour_n from signals s join assets sa on sa.id = s.asset_id
          where not s.is_sample and sa.asset_class = a.asset_class and s.published_at >= date_trunc('hour', now());
          if class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
            why := 'max new published signals per hour for ' || a.asset_class || ' reached';
          end if;
        end if;
      end if;
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    begin
      insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner, reason_version,
                           status, is_sample, candidate_id, rule, published_at, expires_at)
      values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
              round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,
              null,
              'active', false, c.id, c.rule, now(),
              now() + tf_interval(c.timeframe) * vet_setting('signal_lifetime_bars', a.asset_class))
      returning id into sid;
    exception when others then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || sqlerrm where id = c.id;
      continue;
    end;
    insert into signal_events (signal_id, kind, price, note) values (sid, 'published', c.entry_price, 'Approved by ' || coalesce(c.reviewed_by, 'a reviewer'));
    insert into signal_sources (signal_id, source_id) values (sid, src) on conflict do nothing;
    update signal_candidates set published_signal_id = sid where id = c.id;
    made := made + 1;
  end loop;
  return made;
end $$;
