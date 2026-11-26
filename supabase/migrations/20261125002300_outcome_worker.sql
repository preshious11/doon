-- Outcome worker (Part B, step 5). On each new final candle of a signal's timeframe, check the candle's high and low
-- against the signal. Rules, all conservative:
--   * A signal is "entered" only when a candle's range touches its entry price. If price runs to TP1 without ever
--     touching the entry, the signal is cancelled: it never traded and is left out of the record.
--   * On the candle that touches the entry, only the stop is checked. We cannot tell the order inside a candle, so
--     targets count from the next candle.
--   * If one candle touches both a target and the stop, the stop is recorded first and the event notes it.
--   * The stop stays at its original level, so a stop after TP1 or TP2 still records -1R.
--   * Result is in R: 1R is the distance from entry to the stop.

create function candle_outcome(p_dir direction, p_entry numeric, p_stop numeric, p_tp1 numeric, p_tp2 numeric, p_tp3 numeric,
                               p_entered boolean, p_tp_reached int, p_high numeric, p_low numeric) returns jsonb
language plpgsql immutable as $$
declare
  buy boolean := p_dir = 'buy';
  touches boolean := p_low <= p_entry and p_high >= p_entry;
  stop_hit boolean := case when buy then p_low <= p_stop else p_high >= p_stop end;
  top int := 0;
begin
  if not p_entered then
    if touches then
      return jsonb_build_object('entered', true, 'entry_event', true, 'stopped', stop_hit, 'tp', 0, 'cancelled', false,
                                'note', case when stop_hit then 'Entry and stop were touched by the same candle; recorded as stopped.' end);
    end if;
    if (buy and p_high >= p_tp1) or (not buy and p_low <= p_tp1) then
      return jsonb_build_object('entered', false, 'entry_event', false, 'stopped', false, 'tp', 0, 'cancelled', true,
                                'note', 'Price reached TP1 without ever touching the entry.');
    end if;
    return jsonb_build_object('entered', false, 'entry_event', false, 'stopped', false, 'tp', 0, 'cancelled', false);
  end if;
  top := case
    when (buy and p_high >= p_tp3) or (not buy and p_low <= p_tp3) then 3
    when (buy and p_high >= p_tp2) or (not buy and p_low <= p_tp2) then 2
    when (buy and p_high >= p_tp1) or (not buy and p_low <= p_tp1) then 1
    else 0 end;
  if top <= p_tp_reached then top := p_tp_reached; end if;
  if stop_hit then
    return jsonb_build_object('entered', true, 'entry_event', false, 'stopped', true, 'tp', p_tp_reached, 'cancelled', false,
      'note', case when top > p_tp_reached then 'A target and the stop were touched by the same candle; the stop is recorded first.' end);
  end if;
  return jsonb_build_object('entered', true, 'entry_event', false, 'stopped', false, 'tp', top, 'cancelled', false);
end $$;

create function r_multiple(p_dir direction, p_entry numeric, p_stop numeric, p_exit numeric) returns numeric
language sql immutable as $$
  select round(((case when p_dir = 'buy' then p_exit - p_entry else p_entry - p_exit end) / abs(p_entry - p_stop))::numeric, 2)
$$;

-- Close a signal and write its final event.
create function close_signal(p_id uuid, p_status signal_status, p_kind signal_event_kind, p_exit numeric, p_at timestamptz, p_note text,
                             p_write_event boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare s signals; r numeric; pct numeric;
begin
  select * into s from signals where id = p_id;
  if p_status in ('stopped', 'tp3_hit', 'expired') and s.entry_reached_at is not null then
    r := r_multiple(s.direction, s.entry_price, s.stop_loss, p_exit);
    pct := round(((case when s.direction = 'buy' then p_exit - s.entry_price else s.entry_price - p_exit end) / s.entry_price * 100)::numeric, 4);
  end if;
  update signals set status = p_status, closed_at = p_at, result_r = r, result_pct = pct, close_note = p_note where id = p_id;
  if p_write_event then
    insert into signal_events (signal_id, kind, price, occurred_at, note) values (p_id, p_kind, p_exit, p_at, p_note);
  end if;
end $$;

create function track_outcomes() returns int
language plpgsql security definer set search_path = public as $$
declare
  s signals; cd record; out jsonb; events int := 0; closed boolean; tp int; k int; closes timestamptz; last_close numeric;
begin
  for s in select * from signals where not is_sample and status in ('active', 'tp1_hit', 'tp2_hit') order by published_at loop
    closed := false;
    tp := case s.status when 'tp1_hit' then 1 when 'tp2_hit' then 2 else 0 end;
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
      -- Expiry.
      if s.expires_at is not null and now() > s.expires_at then
        select close into last_close from candles where asset_id = s.asset_id and timeframe = s.timeframe and is_final order by open_time desc limit 1;
        if s.entry_reached_at is not null then
          perform close_signal(s.id, 'expired', 'expired', coalesce(last_close, s.entry_price), now(), 'Expired without reaching the stop or the last target; result taken at the last final close.');
        else
          perform close_signal(s.id, 'cancelled', 'cancelled', null, now(), 'Entry was never reached before the signal expired.');
        end if;
        events := events + 1;
      end if;
    end if;
  end loop;
  return events;
end $$;

-- A person can close a signal by hand at a price they record.
create function close_signal_manual(p_id uuid, p_price numeric, p_reviewer text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s signals;
begin
  select * into s from signals where id = p_id and status in ('active', 'tp1_hit', 'tp2_hit') and not is_sample;
  if not found then raise exception 'signal % is not open', p_id; end if;
  if s.entry_reached_at is null then
    perform close_signal(p_id, 'cancelled', 'manual_closed', null, now(), 'Closed by ' || p_reviewer || ' before the entry was reached: ' || p_reason);
  else
    perform close_signal(p_id, 'expired', 'manual_closed', p_price, now(), 'Closed by ' || p_reviewer || ': ' || p_reason);
  end if;
end $$;

revoke all on function candle_outcome(direction, numeric, numeric, numeric, numeric, numeric, boolean, int, numeric, numeric),
  r_multiple(direction, numeric, numeric, numeric), close_signal(uuid, signal_status, signal_event_kind, numeric, timestamptz, text, boolean),
  track_outcomes(), close_signal_manual(uuid, numeric, text, text) from public, anon, authenticated;
select cron.schedule('track-outcomes', '* * * * *', $$select track_outcomes()$$);
