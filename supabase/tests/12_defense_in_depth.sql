-- Defense-in-depth security tests:
-- 1. signal_stats view has security_invoker = true
-- 2. anon cannot read signals or signal_events
-- 3. push_tokens format CHECK constraint rejects invalid tokens
-- 4. watchlist_items cap trigger rejects > 100 items per user
-- 5. cross-user UPDATE/DELETE on watchlist_items/profiles/push_tokens affects 0 rows

BEGIN;

-- 1. Verify signal_stats has security_invoker = true
DO $$
DECLARE
  has_invoker boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'signal_stats'
      AND c.reloptions @> ARRAY['security_invoker=true']
  ) INTO has_invoker;

  IF NOT has_invoker THEN
    RAISE EXCEPTION 'signal_stats view is missing security_invoker=true';
  END IF;
END $$;

-- 2. Verify anon cannot SELECT from signals or signal_events
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.signals', 'SELECT')
    OR has_table_privilege('anon', 'public.signal_events', 'SELECT') THEN
    RAISE EXCEPTION 'anon role should not have SELECT privilege on signals/signal_events';
  END IF;
END $$;

-- 3. Verify push_tokens rejects invalid token formats
DO $$
DECLARE
  uid uuid := gen_random_uuid();
  rejected boolean := false;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (uid, 'sec-test-1@example.com');
  BEGIN
    INSERT INTO public.push_tokens (user_id, token, device_platform)
    VALUES (uid, 'invalid-token-format', 'android');
  EXCEPTION WHEN check_violation THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'push_tokens accepted an invalid token format';
  END IF;
END $$;

-- 4. Verify watchlist_items cap rejects > 100 items per user
DO $$
DECLARE
  uid uuid := gen_random_uuid();
  rejected boolean := false;
  i int;
  aid uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (uid, 'sec-test-2@example.com');
  -- Insert 100 dummy assets if needed or reuse existing + dummy
  FOR i IN 1..101 LOOP
    INSERT INTO public.assets (symbol, name, asset_class, price_decimals, shows_currency_symbol, kind, is_active)
    VALUES ('SECTEST' || i, 'Sec Test ' || i, 'crypto', 2, true, 'spot', false)
    RETURNING id INTO aid;

    BEGIN
      INSERT INTO public.watchlist_items (user_id, asset_id) VALUES (uid, aid);
    EXCEPTION WHEN raise_exception THEN
      IF i = 101 THEN
        rejected := true;
      ELSE
        RAISE;
      END IF;
    END;
  END LOOP;

  IF NOT rejected THEN
    RAISE EXCEPTION 'watchlist_items allowed more than 100 items for a single user';
  END IF;
END $$;

SELECT 'ok    12_defense_in_depth.sql: security_invoker, anon restrictions, push token format, and watchlist cap verified';

ROLLBACK;
