-- Release pass 1.1: an entry counts only when price trades at the entry price after the signal candle closed.
-- Before, the live check marked a crypto signal as entered when the live price came within a quarter of the stop distance of the entry,
-- so a signal could count as entered (and win) without price ever trading at the entry.
-- A buy is entered when the live price is at or below the entry, a sell when it is at or above it (a resting order at the entry would fill).
-- Candle-based tracking already worked this way (candle_outcome) and is not changed.
create or replace function public.check_live_entries()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s record; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_outcomes'));
  for s in
    select sg.id, sg.entry_price, sg.direction, lp.price
    from signals sg
    join assets a on a.id = sg.asset_id
    join latest_prices lp on lp.asset_id = a.id
    where not sg.is_sample and sg.status = 'active' and sg.entry_reached_at is null
      and a.asset_class = 'crypto' and not lp.is_sample and lp.price > 0
      and lp.fetched_at >= now() - interval '15 minutes'
  loop
    if (s.direction = 'buy' and s.price <= s.entry_price) or (s.direction = 'sell' and s.price >= s.entry_price) then
      update signals set entry_reached_at = now() where id = s.id and entry_reached_at is null;
      insert into signal_events (signal_id, kind, price, occurred_at, note) values (s.id, 'entry_reached', s.entry_price, now(), 'live price');
      n := n + 1;
    end if;
  end loop;
  return n;
end $function$;
revoke all on function public.check_live_entries() from public, anon, authenticated;

-- The two signals that were marked entered by the old zone rule while candles never traded at the entry (found by replaying all 292 signals).
-- Each goes through the audited function (audit row, reason, who) and gets one visible result_corrected event. Only touched while still in the state that was replayed.
do $$
declare r record; n int := 0;
begin
  for r in select * from (values
    ('ab85a344-c9cd-4ac8-8c04-c53744a106e1', 'tp3_hit', 'cancelled', 'PRIME/USDT'),
    ('81dcd0ae-1f8d-4b90-9ab1-408697d1a617', 'active', 'active', 'BCH/USDT')
  ) as v(id, was_status, new_status, sym)
  loop
    continue when not exists (select 1 from signals s where s.id = r.id::uuid and s.status::text = r.was_status and s.entry_reached_at is not null
      and not exists (select 1 from candles c where c.asset_id = s.asset_id and c.timeframe = s.timeframe and c.is_final and c.low <= s.entry_price and c.high >= s.entry_price
                        and c.open_time >= coalesce((select k.candle_open_time + tf_interval(s.timeframe) from signal_candidates k where k.id = s.candidate_id), s.published_at)));
    if r.new_status = 'cancelled' then
      perform audited_signal_result_change(r.id::uuid,
        jsonb_build_object('status', 'cancelled', 'highest_tp', 0, 'result_r', null, 'result_pct', null, 'entry_reached_at', null,
                           'close_note', 'Result corrected: price never traded at the entry after the signal candle, so the signal was never entered.'),
        'entry price was never traded; entry had been marked from a live price near the entry', 'release-pass');
    else
      perform audited_signal_result_change(r.id::uuid, jsonb_build_object('entry_reached_at', null),
        'entry price was never traded; entry had been marked from a live price near the entry', 'release-pass');
    end if;
    insert into signal_events (signal_id, kind, price, note)
    values (r.id::uuid, 'result_corrected', null, 'Result corrected: the entry price was not traded after the signal candle, so the signal is ' || case when r.new_status = 'cancelled' then 'counted as never entered' else 'still waiting for the entry' end);
    n := n + 1;
  end loop;
  raise notice 'corrected % signals', n;
end $$;
