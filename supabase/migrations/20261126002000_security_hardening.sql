-- Comprehensive RLS, privilege, and SECURITY DEFINER search_path hardening.

-- 1. Ensure 100% of base tables in public have Row Level Security enabled.
DO $$
DECLARE
  tbl record;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
  END LOOP;
END $$;

-- 2. Lock down internal secrets, rate-limit ledgers, and health tables from anon/authenticated.
DO $$
DECLARE
  internal_tbl text;
BEGIN
  FOREACH internal_tbl IN ARRAY ARRAY[
    'app_secrets',
    'provider_limits',
    'provider_calls',
    'provider_alerts',
    'feed_health'
  ]
  LOOP
    IF to_regclass('public.' || internal_tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', internal_tbl);
    END IF;
  END LOOP;
END $$;

-- 3. Enforce read-only access for anon/authenticated on public catalogue tables.
DO $$
DECLARE
  cat_tbl text;
BEGIN
  FOREACH cat_tbl IN ARRAY ARRAY[
    'assets',
    'platforms',
    'signals',
    'signal_events',
    'news_articles',
    'news_article_assets',
    'market_alerts',
    'lessons',
    'experience_levels',
    'economic_events'
  ]
  LOOP
    IF to_regclass('public.' || cat_tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM PUBLIC, anon, authenticated', cat_tbl);
    END IF;
  END LOOP;
END $$;

-- 4. Revoke EXECUTE from PUBLIC, anon, authenticated on internal pipeline/ingestion/vetting RPCs.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'ingest_candles',
        'collect_candidates',
        'vet_pending',
        'vet_candidate',
        'publish_approved',
        'track_outcomes',
        'run_alert_detector',
        'detect_move_alerts',
        'detect_event_alerts',
        'dispatch_pending_pushes',
        'invoke_run_pipeline',
        'record_provider_call',
        'upsert_external_quote_and_candidate'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
  END LOOP;
END $$;

-- 5. Pin search_path on all SECURITY DEFINER functions in public to prevent search_path hijacking.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn.sig);
  END LOOP;
END $$;
