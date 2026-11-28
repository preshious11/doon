-- The app shows each open signal's result (profit or loss) from the last final candle of the signal's own timeframe.
-- Candles are not readable by the app, so this small table carries just that one close per open signal.
-- It is separate from the outcome worker and changes none of its logic.
create table signal_marks (
  signal_id uuid primary key references signals(id) on delete cascade,
  price numeric not null,
  candle_open_time timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table signal_marks enable row level security;
create policy signal_marks_read on signal_marks for select to authenticated using (true);
revoke all on signal_marks from anon, authenticated;
grant select on signal_marks to authenticated;

create function refresh_signal_marks() returns int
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
revoke all on function refresh_signal_marks() from public, anon, authenticated;
select refresh_signal_marks();
select cron.schedule('refresh-signal-marks', '* * * * *', $$select refresh_signal_marks()$$);
