-- Release pass 1.1 (second part): PRIME/USDT was marked entered by the old live zone rule and no candle traded at its entry before it closed.
-- The first run of this correction (20261205000100) looked at candles after the signal had closed and skipped it; this one stops at the close time.
do $$
declare s signals; n int := 0;
begin
  select * into s from signals where id = 'ab85a344-c9cd-4ac8-8c04-c53744a106e1' and status = 'tp3_hit' and entry_reached_at is not null;
  if found and not exists (select 1 from candles c where c.asset_id = s.asset_id and c.timeframe = s.timeframe and c.is_final and c.low <= s.entry_price and c.high >= s.entry_price
      and c.open_time >= coalesce((select k.candle_open_time + tf_interval(s.timeframe) from signal_candidates k where k.id = s.candidate_id), s.published_at)
      and c.open_time < s.closed_at) then
    perform audited_signal_result_change(s.id,
      jsonb_build_object('status', 'cancelled', 'highest_tp', 0, 'result_r', null, 'result_pct', null, 'entry_reached_at', null,
                         'close_note', 'Result corrected: price never traded at the entry after the signal candle, so the signal was never entered.'),
      'entry price was never traded; entry had been marked from a live price near the entry', 'release-pass');
    insert into signal_events (signal_id, kind, price, note)
    values (s.id, 'result_corrected', null, 'Result corrected: the entry price was not traded after the signal candle, so the signal is counted as never entered');
    n := 1;
  end if;
  raise notice 'corrected % signals', n;
end $$;
