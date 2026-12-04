-- Fix pass A1: the tracker also checks the candle that was forming when the signal was published.
-- Before, candles opening at or after published_at were read, so the whole candle that followed the signal candle was skipped.
-- The first candle checked is now the one that opens when the signal candle closes. Closed results are not touched; only signals still open are affected.
create or replace function public.track_outcomes()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  s signals; cd record; out jsonb; events int := 0; closed boolean; tp int; k int; closes timestamptz; last_close numeric;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_outcomes'));
  for s in select * from signals where not is_sample and status in ('active', 'tp1_hit', 'tp2_hit') order by published_at loop
    closed := false;
    tp := greatest(s.highest_tp, case s.status when 'tp1_hit' then 1 when 'tp2_hit' then 2 else 0 end);
    for cd in
      select open_time, high, low, close from candles
      where asset_id = s.asset_id and timeframe = s.timeframe and is_final
        and open_time >= coalesce((select k.candle_open_time + tf_interval(s.timeframe) from signal_candidates k where k.id = s.candidate_id), s.published_at)
        and open_time > coalesce(s.last_checked_candle, '-infinity')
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
        and is_final and open_time >= coalesce((select k.candle_open_time + tf_interval(s.timeframe) from signal_candidates k where k.id = s.candidate_id), s.published_at)), last_checked_candle) where id = s.id;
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
end $function$
;
