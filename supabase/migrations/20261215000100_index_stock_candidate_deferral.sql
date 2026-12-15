-- Index and stock EMA-cross candidates fired at the last hourly candle of the trading
-- day were being permanently rejected with "market is closed" by vet_pending. The cron
-- runs every 5 minutes around the clock, so by the time the last NYSE 1h candle closes
-- (4 pm ET / 21:00 UTC) the vetter immediately hits the market_open_at guard inside
-- vet_candidate and rejects. The candidate then expires (~3 h from candle open = ~23:00
-- UTC) before NYSE reopens the next day at 09:30 ET / 14:30 UTC.
--
-- Fix part 1 — vet_pending now skips (defers without rejecting) any candidate whose
-- market is currently closed. The candidate stays pending and is re-evaluated at the
-- next 5-min tick. When the market opens the following session the full vet_candidate
-- check runs as normal, including the market_open_at guard, R:R, ATR width, drift, etc.
--
-- Fix part 2 — max_candidate_age_bars for index and stock is extended from the global
-- default of 2 to 24. For 1h candles: candle_open_time + 1h * (1+24) = 25 h, which
-- covers the overnight gap (NYSE close 4 pm ET → open 9:30 am ET next day = 17.5 h)
-- with 7.5 h of margin. Friday end-of-day candidates still expire over the weekend
-- (25 h < 66 h gap), which is intentional: a signal based on Friday's close should not
-- publish blind on Monday morning after two days of unseen news.

CREATE OR REPLACE FUNCTION public.vet_pending() RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  c    record;
  a    assets;
  why  text;
  passed int := 0;
BEGIN
  FOR c IN
    SELECT sc.id, sc.asset_id
    FROM signal_candidates sc
    WHERE sc.status = 'pending'
      AND sc.vetted_at IS NULL
      AND sc.rule IS NOT NULL
    ORDER BY sc.created_at
  LOOP
    SELECT * INTO a FROM assets WHERE id = c.asset_id;

    -- Defer (do not reject) while the market is closed. The candidate stays pending
    -- and is re-evaluated at each subsequent tick until the market reopens or the
    -- candidate exceeds max_candidate_age_bars.
    IF NOT market_open_at(a.asset_class::text, a.kind, now()) THEN
      CONTINUE;
    END IF;

    why := vet_candidate(c.id);
    IF why IS NULL THEN
      UPDATE signal_candidates
        SET vetted_at  = now(),
            vet_notes  = jsonb_build_object('result', 'passed')
        WHERE id = c.id;
      passed := passed + 1;
    ELSE
      UPDATE signal_candidates
        SET status           = 'rejected',
            rejection_reason = why,
            vetted_at        = now(),
            vet_notes        = jsonb_build_object('result', 'rejected', 'reason', why)
        WHERE id = c.id;
    END IF;
  END LOOP;
  RETURN passed;
END $$;

-- Extend overnight survival window for NYSE-hours asset classes.
DO $$
BEGIN
  INSERT INTO vetting_settings (key, asset_class, value)
  VALUES
    ('max_candidate_age_bars', 'index', '24'),
    ('max_candidate_age_bars', 'stock', '24')
  ON CONFLICT (key, asset_class) DO UPDATE SET value = EXCLUDED.value;
END $$;

REVOKE ALL ON FUNCTION vet_pending() FROM public, anon, authenticated;
