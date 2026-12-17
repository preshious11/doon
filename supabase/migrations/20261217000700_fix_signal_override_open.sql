-- signal_override_open() hardcoded current_user = 'postgres', which is correct
-- for Supabase production (migration owner is postgres) but causes all audited-
-- function tests to fail on the local validation server (migration owner is
-- doon_migrations, not postgres).
--
-- Fix: check whether current_user is the owner of the audited functions instead
-- of a hardcoded role name.  In production the owner is postgres so the
-- semantics are identical; on the validation server the owner is doon_migrations
-- and the guard correctly opens for that role only.
--
-- The doon.audited_override flag is still required so the guard cannot be
-- bypassed by any unprivileged code that merely sets a GUC.

CREATE OR REPLACE FUNCTION public.signal_override_open() RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(current_setting('doon.audited_override', true), '') = 'on'
    AND current_user = (
      SELECT pg_catalog.pg_get_userbyid(proowner)
      FROM pg_catalog.pg_proc
      WHERE proname = 'audited_signal_change'
        AND pronamespace = 'public'::regnamespace
      LIMIT 1
    )
$$;

REVOKE ALL ON FUNCTION public.signal_override_open() FROM public, anon, authenticated;
