-- trim_old_candles keeps only the newest 300 candles per asset and timeframe. That is enough for most series, but forex and
-- spot gold build their 4h candles from 1h candles and need about 1,200 hourly candles behind them to reach the 205 4h candles
-- the trend gate requires. The nightly trim was deleting that history (and the 4h candles built from it were then dropped).
-- Those hourly series now keep 1,500; everything else keeps 300 as before. Forex and gold are 11 assets, so the cost is small.
create or replace function trim_old_candles() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare deleted_count int := 0;
begin
  with ranked as (
    select c.asset_id, c.timeframe, c.open_time,
           row_number() over (partition by c.asset_id, c.timeframe order by c.open_time desc) as rn,
           (c.timeframe = '1h' and (a.asset_class = 'forex' or (a.asset_class = 'commodity' and a.kind = 'spot'))) as deep
    from candles c join assets a on a.id = c.asset_id
  )
  delete from candles c using ranked r
  where c.asset_id = r.asset_id and c.timeframe = r.timeframe and c.open_time = r.open_time
    and r.rn > case when r.deep then 1500 else 300 end;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end $$;
revoke all on function trim_old_candles() from public, anon, authenticated;
