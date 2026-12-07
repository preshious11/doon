-- Restores the zone rule in check_live_entries (entry within entry_zone_atr x stop distance / 1.5 of the live price).
-- The two corrections wrote signal_audit rows (changed_by 'release-pass') holding the old values. To undo them:
--   select audited_signal_result_change(signal_id, old_values - 'close_note', 'rollback of release-pass correction', 'release-pass') from signal_audit where changed_by = 'release-pass' and action = 'change_result';
-- (the result_corrected events stay as history).
create or replace function public.check_live_entries() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare s record; zone numeric; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_outcomes'));
  for s in
    select sg.id, sg.entry_price, sg.stop_loss, lp.price from signals sg join assets a on a.id = sg.asset_id join latest_prices lp on lp.asset_id = a.id
    where not sg.is_sample and sg.status = 'active' and sg.entry_reached_at is null and a.asset_class = 'crypto' and not lp.is_sample and lp.price > 0 and lp.fetched_at >= now() - interval '15 minutes'
  loop
    zone := vet_setting('entry_zone_atr', 'crypto') * abs(s.entry_price - s.stop_loss) / 1.5;
    if abs(s.price - s.entry_price) <= zone then
      update signals set entry_reached_at = now() where id = s.id and entry_reached_at is null;
      insert into signal_events (signal_id, kind, price, occurred_at, note) values (s.id, 'entry_reached', s.entry_price, now(), 'live price');
      n := n + 1;
    end if;
  end loop;
  return n;
end $function$;
