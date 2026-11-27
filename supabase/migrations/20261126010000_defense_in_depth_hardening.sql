-- Defense-in-depth hardening: security_invoker views, anon/authenticated bounds,
-- column CHECK constraints, per-user row caps, and push token isolation.

-- 1. Ensure signal_stats view runs with caller's RLS privileges (security_invoker).
ALTER VIEW public.signal_stats SET (security_invoker = true);

-- 2. Restrict anon from reading signals, signal_events, news_articles, market_alerts, and lessons.
DO $$
DECLARE
  auth_only_tbl text;
BEGIN
  FOREACH auth_only_tbl IN ARRAY ARRAY[
    'signals',
    'signal_events',
    'news_articles',
    'news_article_assets',
    'market_alerts',
    'lessons'
  ]
  LOOP
    IF to_regclass('public.' || auth_only_tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', auth_only_tbl);
    END IF;
  END LOOP;
END $$;

-- 3. Column length and format CHECK constraints on user-writable tables.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'display_name'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_display_name_len_chk;
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_display_name_len_chk
      CHECK (display_name IS NULL OR char_length(display_name) <= 60) NOT VALID;
  END IF;

  IF to_regclass('public.push_tokens') IS NOT NULL THEN
    ALTER TABLE public.push_tokens DROP CONSTRAINT IF EXISTS push_tokens_token_format_chk;
    ALTER TABLE public.push_tokens
      ADD CONSTRAINT push_tokens_token_format_chk
      CHECK (
        char_length(token) <= 255
        AND (token LIKE 'ExponentPushToken[%]' OR token LIKE 'ExpoPushToken[%]')
      ) NOT VALID;
  END IF;
END $$;

-- 4. Per-user row count caps (max 100 watchlist items, max 5 push tokens) and push token isolation.
CREATE OR REPLACE FUNCTION public.enforce_watchlist_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM public.watchlist_items WHERE user_id = NEW.user_id;
  IF cnt >= 100 THEN
    RAISE EXCEPTION 'Watchlist limit reached (max 100 items)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_watchlist_cap ON public.watchlist_items;
CREATE TRIGGER trg_enforce_watchlist_cap
  BEFORE INSERT ON public.watchlist_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_watchlist_cap();

CREATE OR REPLACE FUNCTION public.enforce_push_token_isolation_and_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cnt int;
BEGIN
  -- Remove any stale duplicate token owned by another account to prevent cross-account leaks.
  DELETE FROM public.push_tokens
  WHERE token = NEW.token AND user_id <> NEW.user_id;

  SELECT count(*) INTO cnt FROM public.push_tokens WHERE user_id = NEW.user_id;
  IF cnt >= 5 THEN
    RAISE EXCEPTION 'Push token limit reached (max 5 devices)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_push_token_cap ON public.push_tokens;
CREATE TRIGGER trg_enforce_push_token_cap
  BEFORE INSERT ON public.push_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_push_token_isolation_and_cap();
