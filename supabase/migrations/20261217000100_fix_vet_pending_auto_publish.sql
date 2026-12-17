-- Migration 20261215000100 added the market-close deferral to vet_pending() but
-- accidentally dropped four things from the previous version (20261207000100):
--   1. pg_advisory_xact_lock -- prevents concurrent publication races
--   2. FOR UPDATE row lock on the cursor -- prevents duplicate publication
--   3. The auto_publish branch -- set status='accepted' + reviewed_by='auto_vetter'
--   4. The call to publish_approved() after the loop
-- Without these, every vetted candidate stays at status='pending' and is never
-- promoted to an active signal. Auto-publish has been silently broken on production
-- since commit aadb202 (2026-12-15).

CREATE OR REPLACE FUNCTION public.vet_pending() RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  c        record;
  a        assets;
  why      text;
  passed   int := 0;
  auto_pub boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  auto_pub := vet_setting_bool('auto_publish');
  FOR c IN
    SELECT sc.id, sc.asset_id
    FROM signal_candidates sc
    WHERE sc.status = 'pending'
      AND sc.vetted_at IS NULL
      AND sc.rule IS NOT NULL
      AND sc.published_signal_id IS NULL
    ORDER BY sc.created_at, sc.id
    FOR UPDATE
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
      IF auto_pub THEN
        UPDATE signal_candidates
          SET status      = 'accepted',
              reviewed_by = 'auto_vetter',
              reviewed_at = now(),
              vetted_at   = now(),
              vet_notes   = jsonb_build_object('result', 'passed', 'auto_published', true)
          WHERE id = c.id;
      ELSE
        UPDATE signal_candidates
          SET vetted_at = now(),
              vet_notes = jsonb_build_object('result', 'passed')
          WHERE id = c.id;
      END IF;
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

  IF auto_pub AND passed > 0 THEN
    PERFORM publish_approved();
  END IF;

  RETURN passed;
END $$;

REVOKE ALL ON FUNCTION vet_pending() FROM public, anon, authenticated;
