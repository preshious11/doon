-- P0 fix: terms_status() and terms_eligible() are absent from PostgREST's schema
-- cache, blocking the boot sequence for all signed-in users.
--
-- Root cause: both functions were created with CREATE FUNCTION (not CREATE OR REPLACE)
-- in 20261215000800. Something in production caused their EXECUTE grants to be lost
-- or the functions to be absent from the PostgREST schema cache. The restrictive
-- terms_required policies still work (they call terms_eligible via security definer
-- through the policy engine, not via PostgREST), which is why signals load for
-- users with accepted terms but the app-layer check fails before reaching that point.
--
-- Fix: recreate both functions with CREATE OR REPLACE and re-apply exact grants.
-- This is idempotent: safe whether the functions exist or not. The final NOTIFY
-- forces PostgREST to reload its schema cache immediately without waiting for the
-- next automatic refresh.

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
