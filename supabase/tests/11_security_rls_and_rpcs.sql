-- Security test suite: RLS coverage, app_secrets isolation, read-only catalogue, and RPC privilege lockdown.

BEGIN;

-- 1. Every table in public must have RLS enabled.
DO $$
DECLARE
  unprotected text;
BEGIN
  SELECT string_agg(tablename, ', ')
  INTO unprotected
  FROM pg_tables
  WHERE schemaname = 'public'
    AND rowsecurity = false;

  IF unprotected IS NOT NULL THEN
    RAISE EXCEPTION 'Tables without RLS enabled: %', unprotected;
  END IF;
END $$;

-- 2. anon and authenticated must have zero privileges on internal tables.
DO $$
DECLARE
  r text;
  t text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['app_secrets', 'provider_limits', 'provider_calls', 'provider_alerts'] LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN
        IF has_table_privilege(r, 'public.' || t, 'SELECT')
          OR has_table_privilege(r, 'public.' || t, 'INSERT')
          OR has_table_privilege(r, 'public.' || t, 'UPDATE')
          OR has_table_privilege(r, 'public.' || t, 'DELETE') THEN
          RAISE EXCEPTION 'Role % still has privileges on internal table %', r, t;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 3. anon and authenticated must not be able to mutate signals.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(r, 'public.signals', 'INSERT')
      OR has_table_privilege(r, 'public.signals', 'UPDATE')
      OR has_table_privilege(r, 'public.signals', 'DELETE') THEN
      RAISE EXCEPTION 'Role % can mutate public.signals', r;
    END IF;
  END LOOP;
END $$;

-- 4. anon and authenticated must not be able to execute internal pipeline RPCs.
DO $$
DECLARE
  r text;
  fn record;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOR fn IN
      SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = ANY (ARRAY['ingest_candles', 'vet_pending', 'publish_approved', 'track_outcomes', 'invoke_run_pipeline'])
    LOOP
      IF has_function_privilege(r, fn.sig, 'EXECUTE') THEN
        RAISE EXCEPTION 'Role % can execute internal function %', r, fn.sig;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 5. All SECURITY DEFINER functions in public must have search_path pinned.
DO $$
DECLARE
  unpinned text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ')
  INTO unpinned
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef = true
    AND (p.proconfig IS NULL OR NOT EXISTS (
      SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'
    ));

  IF unpinned IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY DEFINER functions missing search_path: %', unpinned;
  END IF;
END $$;

SELECT 'ok    11_security_rls_and_rpcs.sql: all public tables have RLS, internal tables/RPCs locked down, search_path pinned';

ROLLBACK;
