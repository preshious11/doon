-- P0 fix: terms_status() and terms_eligible() are absent from PostgREST's schema
-- cache, blocking the boot sequence for all signed-in users.
--
-- Root cause: migration 20261215000800 created both functions as brand-new with
-- CREATE FUNCTION (not CREATE OR REPLACE) and correct EXECUTE grants, but sent no
-- NOTIFY pgrst. PostgREST held its pre-Dec-15 cache and never saw the new functions.
-- No intermediate migration revoked the grants; the cache was simply never flushed.
--
-- Production state: terms_eligible_for(uuid) is also absent (20261215000800 was not
-- applied to production, or was partially applied). All three functions are recreated
-- here in dependency order. CREATE OR REPLACE is idempotent: safe whether each
-- function exists or not. The final NOTIFY forces PostgREST to reload its schema
-- cache immediately without waiting for the next automatic refresh.

-- Step 1: internal lookup (not exposed through PostgREST — revoke all roles).
create or replace function public.terms_eligible_for(u uuid)
  returns boolean
  language plpgsql
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
declare v text;
begin
  perform public.lock_terms_shared();
  select value into v from public.app_flags where key = 'terms_version';
  return u is not null
    and public.valid_terms_version(v)
    and exists (
      select from public.profiles p
      where p.id = u
        and p.terms_version = v
        and p.terms_accepted_at is not null
        and p.terms_accepted_at <= clock_timestamp()
    );
end $$;
revoke all on function public.terms_eligible_for(uuid) from public, anon, authenticated, service_role;

-- Step 2: session-scoped wrapper (authenticated only).
create or replace function public.terms_eligible()
  returns boolean
  language sql
  volatile
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
  select public.terms_eligible_for(auth.uid())
$$;
revoke all on function public.terms_eligible() from public, anon, service_role;
grant execute on function public.terms_eligible() to authenticated;

-- Step 3: app-facing status RPC (authenticated only).
create or replace function public.terms_status()
  returns jsonb
  language plpgsql
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
declare v text;
begin
  if auth.uid() is null then return jsonb_build_object('status', 'unavailable'); end if;
  perform public.lock_terms_shared();
  select value into v from public.app_flags where key = 'terms_version';
  if not public.valid_terms_version(v) then return jsonb_build_object('status', 'unavailable'); end if;
  return jsonb_build_object(
    'status', case when public.terms_eligible() then 'accepted' else 'required' end,
    'version', v
  );
end $$;
revoke all on function public.terms_status() from public, anon, service_role;
grant execute on function public.terms_status() to authenticated;

-- Force PostgREST schema cache reload so the functions appear immediately.
notify pgrst, 'reload schema';
