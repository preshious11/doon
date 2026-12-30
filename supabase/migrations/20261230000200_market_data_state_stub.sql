-- Unblock OpenAPI contract: market_data_state() was missing from production
-- (20261215001000 never applied). This stub returns the correct shape using
-- only market_open_at() and is_stale (both pre-Dec-15). The full
-- asset_data_unavailable() staleness logic from 20261215001000 is deferred
-- to the full migration planning session.

create or replace function public.market_data_state()
  returns table (asset_id uuid, market_open boolean, data_unavailable boolean)
  language sql volatile security definer
  set search_path = pg_catalog, public, pg_temp
as $$
  select
    a.id,
    public.market_open_at(a.asset_class::text, a.kind, now()),
    a.is_stale
  from public.assets a
  where a.is_active
    and (select public.terms_eligible())
$$;
revoke all on function public.market_data_state() from public, anon, authenticated, service_role;
grant execute on function public.market_data_state() to authenticated;

notify pgrst, 'reload schema';
