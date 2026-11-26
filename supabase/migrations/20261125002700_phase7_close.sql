-- Phase 7 close:
--   1. Result accounting: TP1+ is a win with R of highest TP reached; stop after TP1 keeps the win;
--      expiry after entry with no TP/stop = 0R ('expired'); expiry before entry = 'cancelled' (excluded).
--   2. Vetter correlation caps: max 2 active per asset_class + direction, max 1 published per asset_class per hour.
--   3. Approval gate stale check: refuse if latest final candle > 0.5 ATR from entry.
--   4. Stats SQL view (`signal_stats`) for real closed signals only.
--   5. NYSE early closes (13:00 New York on 2026-11-27 and 2026-12-24).

-- 1. Result accounting ------------------------------------------------------
alter table signals add column if not exists highest_tp int not null default 0;
update signals
set highest_tp = case status
  when 'tp1_hit' then 1
  when 'tp2_hit' then 2
  when 'tp3_hit' then 3
  else highest_tp
end;

create or replace function close_signal(
  p_id uuid,
  p_status signal_status,
  p_kind signal_event_kind,
  p_exit numeric,
  p_at timestamptz,
  p_note text,
  p_write_event boolean default true
) returns void
language plpgsql security definer set search_path = public as $$
declare
  s signals;
  r numeric;
  pct numeric;
  eff_exit numeric;
begin
  select * into s from signals where id = p_id;
  if p_status in ('stopped', 'tp3_hit', 'expired') and s.entry_reached_at is not null then
    if s.highest_tp >= 1 then
      eff_exit := case s.highest_tp
        when 1 then s.tp1
        when 2 then coalesce(s.tp2, s.tp1)
        else coalesce(s.tp3, s.tp2, s.tp1)
      end;
      r := r_multiple(s.direction, s.entry_price, s.stop_loss, eff_exit);
      pct := round(((case when s.direction = 'buy' then eff_exit - s.entry_price else s.entry_price - eff_exit end) / s.entry_price * 100)::numeric, 4);
    elsif p_status = 'expired' and p_kind = 'expired' then
      -- Expired after entry without reaching TP1 or stop: 0R, neither win nor loss.
      r := 0;
      pct := 0;
    else
      eff_exit := p_exit;
      r := r_multiple(s.direction, s.entry_price, s.stop_loss, eff_exit);
      pct := round(((case when s.direction = 'buy' then eff_exit - s.entry_price else s.entry_price - eff_exit end) / s.entry_price * 100)::numeric, 4);
    end if;
  end if;

  update signals
  set status = p_status,
      closed_at = p_at,
      result_r = r,
      result_pct = pct,
      close_note = p_note
  where id = p_id;

  if p_write_event then
    insert into signal_events (signal_id, kind, price, occurred_at, note)
    values (p_id, p_kind, p_exit, p_at, p_note);
  end if;
end $$;

create or replace function track_outcomes() returns int
language plpgsql security definer set search_path = public as $$
declare
  s signals; cd record; out jsonb; events int := 0; closed boolean; tp int; k int; closes timestamptz; last_close numeric;
begin
  for s in select * from signals where not is_sample and status in ('active', 'tp1_hit', 'tp2_hit') order by published_at loop
    closed := false;
    tp := greatest(s.highest_tp, case s.status when 'tp1_hit' then 1 when 'tp2_hit' then 2 else 0 end);
    for cd in
      select open_time, high, low, close from candles
      where asset_id = s.asset_id and timeframe = s.timeframe and is_final
        and open_time >= s.published_at and open_time > coalesce(s.last_checked_candle, '-infinity')
      order by open_time
    loop
      closes := least(cd.open_time + tf_interval(s.timeframe), now());
      out := candle_outcome(s.direction, s.entry_price, s.stop_loss, s.tp1, coalesce(s.tp2, s.tp1), coalesce(s.tp3, coalesce(s.tp2, s.tp1)),
                            s.entry_reached_at is not null, tp, cd.high, cd.low);
      if (out ->> 'entry_event')::boolean then
        update signals set entry_reached_at = closes where id = s.id;
        s.entry_reached_at := closes;
        insert into signal_events (signal_id, kind, price, occurred_at) values (s.id, 'entry_reached', s.entry_price, closes);
        events := events + 1;
      end if;
      if (out ->> 'cancelled')::boolean then
        perform close_signal(s.id, 'cancelled', 'cancelled', null, closes, out ->> 'note');
        closed := true; events := events + 1; exit;
      end if;
      if (out ->> 'stopped')::boolean then
        perform close_signal(s.id, 'stopped', 'stopped', s.stop_loss, closes, out ->> 'note');
        closed := true; events := events + 1; exit;
      end if;
      -- Targets reached on this candle, in order.
      for k in tp + 1 .. (out ->> 'tp')::int loop
        insert into signal_events (signal_id, kind, price, occurred_at)
        values (s.id, (case k when 1 then 'tp1_hit' when 2 then 'tp2_hit' else 'tp3_hit' end)::signal_event_kind,
                case k when 1 then s.tp1 when 2 then s.tp2 else s.tp3 end, closes);
        events := events + 1;
      end loop;
      if (out ->> 'tp')::int > tp then
        tp := (out ->> 'tp')::int;
        update signals set highest_tp = tp where id = s.id;
        if tp >= 3 or (tp = 2 and s.tp3 is null) or (tp = 1 and s.tp2 is null) then
          perform close_signal(s.id, 'tp3_hit', 'tp3_hit', coalesce(s.tp3, s.tp2, s.tp1), closes, null, false);
          closed := true; exit;
        else
          update signals set status = (case tp when 1 then 'tp1_hit' else 'tp2_hit' end)::signal_status where id = s.id;
        end if;
      end if;
      update signals set last_checked_candle = cd.open_time where id = s.id;
    end loop;
    if not closed then
      update signals set last_checked_candle = coalesce((select max(open_time) from candles where asset_id = s.asset_id and timeframe = s.timeframe
        and is_final and open_time >= s.published_at), last_checked_candle) where id = s.id;
      if s.expires_at is not null and now() > s.expires_at then
        select close into last_close from candles where asset_id = s.asset_id and timeframe = s.timeframe and is_final order by open_time desc limit 1;
        if s.entry_reached_at is not null then
          perform close_signal(s.id, 'expired', 'expired', coalesce(last_close, s.entry_price), now(), 'Expired without reaching the stop or the last target.');
        else
          perform close_signal(s.id, 'cancelled', 'cancelled', null, now(), 'not entered: entry was never reached before the signal expired.');
        end if;
        events := events + 1;
      end if;
    end if;
  end loop;
  return events;
end $$;

-- 2. Vetter correlation rules -----------------------------------------------
insert into vetting_settings (key, value, asset_class) values
  ('max_active_per_class_dir', '2', null),
  ('max_published_per_class_hour', '1', null)
on conflict (key, asset_class) do nothing;

create or replace function vet_candidate(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  c signal_candidates;
  a assets;
  risk numeric; rr numeric; stop_atr numeric; latest numeric; active_n int; class_dir_n int; class_hour_n int;
begin
  select * into c from signal_candidates where id = p_id;
  select * into a from assets where id = c.asset_id;
  if a.id is null then return 'asset not found'; end if;
  if now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) then
    return 'candidate is too old: its candle closed more than ' || vet_setting('max_candidate_age_bars', a.asset_class) || ' bars ago';
  end if;
  if a.is_stale then return 'asset data is stale: ' || coalesce(a.stale_reason, 'unknown'); end if;
  if not market_open_at(a.asset_class::text, a.kind, now()) then return 'market is closed'; end if;

  risk := abs(c.entry_price - c.stop_loss);
  if risk = 0 then return 'stop loss equals entry'; end if;
  rr := abs(c.tp2 - c.entry_price) / risk;
  if rr < vet_setting('min_reward_to_risk_tp2', a.asset_class) then
    return 'reward to risk at TP2 is ' || round(rr, 2) || ', below the minimum ' || vet_setting('min_reward_to_risk_tp2', a.asset_class);
  end if;
  stop_atr := risk / nullif(c.atr, 0);
  if stop_atr is null or stop_atr < vet_setting('min_stop_atr', a.asset_class) or stop_atr > vet_setting('max_stop_atr', a.asset_class) then
    return 'stop distance is ' || coalesce(round(stop_atr, 2)::text, 'unknown') || ' ATR, outside the allowed range';
  end if;

  if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
    return 'an active signal already exists on this asset (same or opposite direction)';
  end if;
  if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample
             and s.published_at > now() - make_interval(hours => vet_setting('cooldown_hours', a.asset_class)::int)) then
    return 'asset is in its cooldown period';
  end if;
  select count(*) into active_n from signals s where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit');
  if active_n >= vet_setting('max_active_signals', a.asset_class) then return 'the maximum number of active signals is reached'; end if;

  select count(*) into class_dir_n
  from signals s join assets sa on sa.id = s.asset_id
  where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
    and sa.asset_class = a.asset_class and s.direction = c.direction;
  if class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
    return 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached (' || class_dir_n || ')';
  end if;

  select count(*) into class_hour_n
  from signals s join assets sa on sa.id = s.asset_id
  where not s.is_sample and sa.asset_class = a.asset_class
    and s.published_at >= date_trunc('hour', now());
  if class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
    return 'max new published signals per hour for ' || a.asset_class || ' reached (' || class_hour_n || ')';
  end if;

  select close into latest from candles where asset_id = c.asset_id and timeframe = c.timeframe and is_final order by open_time desc limit 1;
  if latest is not null and abs(latest - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr then
    return 'price has moved more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  end if;
  if exists (select 1 from signal_candidates o where o.asset_id = c.asset_id and o.id <> c.id and o.vetted_at is not null
             and o.status in ('pending', 'accepted') and o.published_signal_id is null) then
    return 'another candidate on this asset is already waiting for review';
  end if;
  return null;
end $$;

-- 3. Approval gate stale check & publisher correlation re-check ------------
create or replace function approve_candidate(p_id uuid, p_reviewer text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c signal_candidates;
  a assets;
  latest numeric;
  max_drift numeric;
begin
  select * into c from signal_candidates
  where id = p_id and status = 'pending' and vetted_at is not null and published_signal_id is null;
  if not found then raise exception 'candidate % is not waiting for review', p_id; end if;

  select * into a from assets where id = c.asset_id;
  select close into latest from candles
  where asset_id = c.asset_id and timeframe = c.timeframe and is_final
  order by open_time desc limit 1;

  max_drift := coalesce(vet_setting('max_price_drift_atr', a.asset_class), 0.5);
  if latest is not null and c.atr is not null and c.atr > 0 and abs(latest - c.entry_price) > max_drift * c.atr then
    raise exception 'cannot approve %: latest final candle (%) is more than % ATR from entry (%)', p_id, latest, max_drift, c.entry_price;
  end if;

  update signal_candidates set status = 'accepted', reviewed_by = p_reviewer, reviewed_at = now()
  where id = p_id;
end $$;

create or replace function publish_approved() returns int
language plpgsql security definer set search_path = public as $$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
  class_dir_n int; class_hour_n int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for c in select * from signal_candidates where status = 'accepted' and published_signal_id is null order by reviewed_at loop
    select * into a from assets where id = c.asset_id;
    why := null;
    if now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) then
      why := 'approved too late: the setup is out of date';
    elsif a.is_stale then why := 'asset data is stale';
    elsif exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
      why := 'an active signal already exists on this asset';
    else
      select count(*) into class_dir_n from signals s join assets sa on sa.id = s.asset_id
      where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
        and sa.asset_class = a.asset_class and s.direction = c.direction;
      if class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
        why := 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached';
      else
        select count(*) into class_hour_n from signals s join assets sa on sa.id = s.asset_id
        where not s.is_sample and sa.asset_class = a.asset_class and s.published_at >= date_trunc('hour', now());
        if class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
          why := 'max new published signals per hour for ' || a.asset_class || ' reached';
        end if;
      end if;
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    begin
      insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner,
                           status, is_sample, candidate_id, rule, published_at, expires_at)
      values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
              round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,
              'active', false, c.id, c.rule, now(),
              now() + tf_interval(c.timeframe) * vet_setting('signal_lifetime_bars', a.asset_class))
      returning id into sid;
    exception when others then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || sqlerrm where id = c.id;
      continue;
    end;
    insert into signal_events (signal_id, kind, price, note) values (sid, 'published', c.entry_price, 'Approved by ' || coalesce(c.reviewed_by, 'a reviewer'));
    insert into signal_sources (signal_id, source_id) values (sid, src) on conflict do nothing;
    update signal_candidates set published_signal_id = sid where id = c.id;
    made := made + 1;
  end loop;
  return made;
end $$;

-- 4. Stats SQL View (real closed signals only) ------------------------------
create or replace view signal_stats as
with periods(period, span) as (
  values ('7d', interval '7 days'), ('30d', interval '30 days'), ('all', interval '1000 years')
),
real_closed as (
  select s.id, a.asset_class::text as asset_class, a.symbol, s.closed_at,
         (s.highest_tp >= 1 or s.status = 'tp3_hit') as is_win,
         (s.status = 'stopped' and s.highest_tp = 0) as is_loss,
         (s.status = 'expired' and s.highest_tp = 0) as is_expired,
         coalesce(s.result_r, 0)::numeric as result_r
  from signals s
  join assets a on a.id = s.asset_id
  where not s.is_sample
    and s.status in ('tp3_hit', 'stopped', 'expired')
    and s.closed_at is not null
),
bucketed as (
  select p.period,
         coalesce(rc.asset_class, 'all') as asset_class,
         coalesce(rc.symbol, 'all') as symbol,
         count(rc.id)::int as closed_count,
         count(*) filter (where rc.is_win)::int as wins,
         count(*) filter (where rc.is_loss)::int as losses,
         count(*) filter (where rc.is_expired)::int as expired_count,
         round(count(*) filter (where rc.is_win)::numeric / nullif(count(*) filter (where rc.is_win or rc.is_loss), 0) * 100, 1) as win_rate,
         round(coalesce(sum(rc.result_r), 0), 2) as net_r,
         round(avg(rc.result_r), 2) as avg_r
  from periods p
  join real_closed rc on rc.closed_at >= now() - p.span
  group by grouping sets (
    (p.period),
    (p.period, rc.asset_class),
    (p.period, rc.asset_class, rc.symbol)
  )
)
select period, asset_class, symbol, closed_count, wins, losses, expired_count, win_rate, net_r, avg_r
from bucketed;

grant select on signal_stats to authenticated;

-- 5. NYSE Early Closes (13:00 New York) -------------------------------------
create table if not exists us_market_early_closes (
  day date primary key,
  close_time time not null,
  name text not null
);
alter table us_market_early_closes enable row level security;
revoke all on us_market_early_closes from anon, authenticated;

insert into us_market_early_closes (day, close_time, name) values
  ('2026-11-27', '13:00', 'Day after Thanksgiving'),
  ('2026-12-24', '13:00', 'Christmas Eve')
on conflict (day) do update set close_time = excluded.close_time, name = excluded.name;

create or replace function market_open_at(p_class text, p_kind text, at timestamptz) returns boolean
language sql stable as $$
  select case
    when p_class = 'crypto' then true
    when p_class = 'stock' or p_kind = 'proxy' then
      extract(isodow from at at time zone 'America/New_York') <= 5
      and (at at time zone 'America/New_York')::time >= time '09:30'
      and (at at time zone 'America/New_York')::time < coalesce(
        (select e.close_time from us_market_early_closes e where e.day = (at at time zone 'America/New_York')::date),
        time '16:00'
      )
      and not exists (select 1 from us_market_holidays h where h.day = (at at time zone 'America/New_York')::date)
    else
      case extract(isodow from at at time zone 'America/New_York')
        when 6 then false
        when 7 then (at at time zone 'America/New_York')::time >= time '17:00'
        when 5 then (at at time zone 'America/New_York')::time < time '17:00'
        else true
      end
  end
$$;

revoke all on function close_signal(uuid, signal_status, signal_event_kind, numeric, timestamptz, text, boolean),
  track_outcomes(), vet_candidate(uuid), approve_candidate(uuid, text), publish_approved() from public, anon, authenticated;
