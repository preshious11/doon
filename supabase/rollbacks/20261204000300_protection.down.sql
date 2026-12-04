select cron.unschedule('operator-checks'); select cron.unschedule('dispatch-operator-alerts'); select cron.unschedule('daily-self-check'); select cron.unschedule('weekly-review');
drop view if exists operator_status; drop view if exists weekly_summary;
drop function if exists weekly_review(); drop function if exists dispatch_operator_alerts(); drop function if exists operator_checks(); drop function if exists daily_self_check();
drop function if exists signal_levels_problem(signals); drop function if exists circuit_check(); drop function if exists trip_circuit_breaker(text); drop function if exists raise_operator_alert(text, text, text, interval); drop function if exists report_app_error(text, text, text, text, text);
-- restores publish_gate without the two switch checks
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
delete from app_flags where key in ('publishing_paused', 'circuit_breaker_tripped');
delete from vetting_settings where key like 'breaker_%' or key in ('db_size_alert_mb', 'gemini_alert_requests', 'push_failure_alert_percent');
drop table if exists app_errors; drop table if exists backup_log; drop table if exists self_check_results; drop table if exists circuit_events; drop table if exists operator_alerts; drop table if exists operator_settings;
