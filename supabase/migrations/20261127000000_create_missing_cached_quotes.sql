-- New assets have candles but no latest_prices row. Insert the cached quote,
-- rather than silently updating zero rows. Use the observation's timestamp.
create or replace function public.refresh_asset_quote(p_asset_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  latest candles;
  previous_close numeric;
begin
  select * into latest from candles
  where asset_id = p_asset_id and timeframe in ('15m', '1h', '1d') and close > 0
  order by open_time desc, tf_interval(timeframe) asc limit 1;
  if not found then return; end if;

  select close into previous_close from candles
  where asset_id = p_asset_id and timeframe = latest.timeframe
    and open_time <= latest.open_time - interval '24 hours'
  order by open_time desc limit 1;

  insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, checked_at, is_sample)
  values (p_asset_id, latest.close,
    case when previous_close > 0 then round((latest.close / previous_close - 1) * 100, 4) end,
    latest.fetched_at, now(), false)
  on conflict (asset_id) do update set
    price = excluded.price,
    change_24h_pct = coalesce(excluded.change_24h_pct, latest_prices.change_24h_pct),
    fetched_at = excluded.fetched_at,
    checked_at = excluded.checked_at,
    is_sample = false;
end $$;

revoke all on function public.refresh_asset_quote(uuid) from public, anon, authenticated;

-- Keep the installed ingestion function's scheduling, limits and hardening.
-- Replace just its update-only quote block with the insert/update helper.
do $migration$
declare definition text;
begin
  select pg_get_functiondef('public.ingest_candles()'::regprocedure) into definition;
  if position('perform refresh_asset_quote(' in definition) = 0 then
    if position('update latest_prices set price = newest_close' in definition) = 0 then
      raise exception 'Unrecognized ingest_candles quote block; no changes applied';
    end if;
    definition := regexp_replace(definition,
      'update latest_prices set price = newest_close[^;]+;',
      'perform refresh_asset_quote((target ->> ''asset_id'')::uuid);');
    execute definition;
  end if;
end $migration$;

-- Repair previously ingested assets without generating prices or external calls.
select public.refresh_asset_quote(id) from public.assets where is_active;
