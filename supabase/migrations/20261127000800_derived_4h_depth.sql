-- Derived 4h candles (forex and gold) are built from 1h candles. Two fixes:
--   * They looked back only 40 days, so history could never reach the 205 bars the trend gate needs. It is now 200 days.
--   * A 4h candle is only final when all four hours exist; a bucket with missing hours stays open until the missing
--     hour arrives, and old incomplete buckets are removed instead of being stored as if they were whole.
create or replace function build_derived_4h(p_asset uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with src as (
    select to_timestamp(floor(extract(epoch from open_time) / 14400) * 14400) bucket, open_time, open, high, low, close, volume
    from candles where asset_id = p_asset and timeframe = '1h' and open_time > now() - interval '200 days'
  ), agg as (
    select bucket,
      (array_agg(open order by open_time))[1] o, max(high) h, min(low) l, (array_agg(close order by open_time desc))[1] c,
      sum(volume) v, count(*) bars
    from src group by bucket
    having count(*) = 4 or bucket + interval '4 hours' > now()
  ), ins as (
    insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
    select p_asset, '4h', bucket, o, h, l, c, v, 'derived', bars = 4 and bucket + interval '4 hours' <= now() from agg
    on conflict (asset_id, timeframe, open_time) do update
      set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume,
          is_final = candles.is_final or excluded.is_final, fetched_at = now()
      where not candles.is_final
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function build_derived_4h(uuid) from public, anon, authenticated;

-- Remove old derived 4h candles that were built from fewer than four hours.
delete from candles c
where c.timeframe = '4h' and c.source = 'derived' and c.open_time + interval '4 hours' <= now()
  and (select count(*) from candles h where h.asset_id = c.asset_id and h.timeframe = '1h'
         and h.open_time >= c.open_time and h.open_time < c.open_time + interval '4 hours') < 4;

-- Rebuild every asset that already has a derived 4h series.
select build_derived_4h(asset_id) from (select distinct asset_id from candles where timeframe = '4h' and source = 'derived') x;
