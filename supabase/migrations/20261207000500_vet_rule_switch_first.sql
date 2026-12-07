-- A candidate for a rule or timeframe that is switched off is refused at the start of vetting. Before, it was accepted first, counted toward the hourly and daily limits while it waited, and then refused at the publish gate, which used up the slots that publishable candidates needed.
CREATE OR REPLACE FUNCTION public.vet_candidate(p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c signal_candidates;
  a assets;
  risk numeric; rr numeric; stop_atr numeric; latest numeric; active_n int; class_dir_n int; class_hour_n int; class_day_n int; queued_n int;
BEGIN
  SELECT * INTO c FROM signal_candidates WHERE id = p_id;
  SELECT * INTO a FROM assets WHERE id = c.asset_id;
  IF a.id IS NULL THEN RETURN 'asset not found'; END IF;
  IF now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) THEN
    RETURN 'candidate is too old: its candle closed more than ' || vet_setting('max_candidate_age_bars', a.asset_class) || ' bars ago';
  END IF;
  IF c.rule IS NOT NULL AND NOT vet_setting_bool('rule_enabled:' || c.rule) THEN RETURN 'not published: publishing is switched off for the ' || c.rule || ' rule'; END IF;
  IF NOT vet_setting_bool('timeframe_enabled:' || c.timeframe::text) THEN RETURN 'not published: publishing is switched off for the ' || c.timeframe || ' timeframe'; END IF;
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

  IF EXISTS (SELECT 1 FROM signal_candidates q WHERE q.asset_id = c.asset_id AND q.id <> c.id AND q.status = 'accepted' AND q.published_signal_id IS NULL) THEN RETURN 'this asset already has a signal about to be published'; END IF; SELECT count(*) INTO active_n FROM signals s WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit');
  IF active_n >= vet_setting('max_active_signals', a.asset_class) THEN
    RETURN 'the maximum number of active signals is reached';
  END IF;

  SELECT count(*) INTO class_dir_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit')
    AND sa.asset_class = a.asset_class AND s.direction = c.direction;
  class_dir_n := class_dir_n + (SELECT count(*) FROM signal_candidates q JOIN assets qa ON qa.id = q.asset_id WHERE q.id <> c.id AND q.status = 'accepted' AND q.published_signal_id IS NULL AND qa.asset_class = a.asset_class AND q.direction = c.direction); IF class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) THEN
    RETURN 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached (' || class_dir_n || ')';
  END IF;

  SELECT count(*) INTO class_hour_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND sa.asset_class = a.asset_class
    AND s.published_at >= date_trunc('hour', now());
  SELECT count(*) INTO queued_n FROM signal_candidates q JOIN assets qa ON qa.id = q.asset_id WHERE q.id <> c.id AND q.status = 'accepted' AND q.published_signal_id IS NULL AND qa.asset_class = a.asset_class; class_hour_n := class_hour_n + queued_n; IF class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) THEN
    RETURN 'max new published signals per hour for ' || a.asset_class || ' reached (' || class_hour_n || ')';
  END IF;
SELECT count(*) INTO class_day_n  FROM signals s JOIN assets sa ON sa.id = s.asset_id  WHERE NOT s.is_sample AND sa.asset_class = a.asset_class    AND s.published_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';  class_day_n := class_day_n + queued_n; IF class_day_n >= vet_setting('max_published_per_class_day', a.asset_class) THEN    RETURN 'daily limit of new ' || a.asset_class || ' signals reached (' || class_day_n || ')';  END IF;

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
END $function$
;
