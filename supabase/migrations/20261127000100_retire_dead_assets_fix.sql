-- An asset whose newest candle is older than 14 days has stopped trading. One with no candles at all gets a day's grace.
create or replace function deactivate_dead_assets() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with dead as (
    select a.id from assets a
    where a.is_active and a.asset_class = 'crypto' and a.quote_provider = 'binance'
      and (
        (select max(c.open_time) from candles c where c.asset_id = a.id and c.timeframe = '1h' and c.is_final) < now() - interval '14 days'
        or (not exists (select 1 from candles c where c.asset_id = a.id) and a.created_at < now() - interval '1 day')
      )
  ), upd as (
    update assets set is_active = false, stale_reason = 'no recent candles; retired' where id in (select id from dead) returning 1
  ) select count(*) into n from upd;
  return n;
end $$;
revoke all on function deactivate_dead_assets() from public, anon, authenticated;
select deactivate_dead_assets();
