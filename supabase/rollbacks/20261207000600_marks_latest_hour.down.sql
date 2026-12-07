create or replace function public.refresh_signal_marks() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with latest as (
    select s.id as signal_id, c.close as price, c.open_time
    from signals s
    join lateral (
      select close, open_time from candles
      where asset_id = s.asset_id and timeframe = s.timeframe and is_final
      order by open_time desc limit 1
    ) c on true
    where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
  ), up as (
    insert into signal_marks (signal_id, price, candle_open_time)
    select signal_id, price, open_time from latest
    on conflict (signal_id) do update
      set price = excluded.price, candle_open_time = excluded.candle_open_time, updated_at = now()
      where signal_marks.candle_open_time < excluded.candle_open_time
    returning 1
  )
  select count(*) into n from up;
  return n;
end $$;
