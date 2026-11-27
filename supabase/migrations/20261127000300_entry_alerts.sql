-- Signals are published as pending setups: price has to reach the entry before there is anything to act on.
-- 1. The "new signal" push now carries the levels and says an alert follows when price reaches entry.
-- 2. A new push fires when price reaches the entry ("entry_reached"), with entry, stop and first target.
create or replace function queue_signal_event_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sig signals;
  sym text;
  dec int;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 10);
  nkind notification_kind;
  ntitle text;
  nbody text;
  payload jsonb;
  side text;
  levels text;
begin
  select * into sig from signals where id = new.signal_id;
  if not found or sig.is_sample then return new; end if;

  select symbol, coalesce(price_decimals, 2) into sym, dec from assets where id = sig.asset_id;
  side := initcap(sig.direction::text);
  levels := 'Entry ' || round(sig.entry_price::numeric, dec)::text
    || ' · Stop ' || round(sig.stop_loss::numeric, dec)::text
    || ' · TP1 ' || round(sig.tp1::numeric, dec)::text;

  if new.kind = 'published' then
    nkind := 'new_signal';
    ntitle := 'New ' || side || ' setup: ' || sym;
    nbody := levels || '. We will alert you when price reaches the entry.';
  elsif new.kind = 'entry_reached' then
    nkind := 'new_signal';
    ntitle := 'Entry reached: ' || sym || ' ' || side;
    nbody := 'Price is at the entry. ' || levels || '.';
  elsif new.kind in ('tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired') then
    nkind := 'signal_update';
    ntitle := case new.kind
      when 'tp1_hit' then sym || ' hit TP1'
      when 'tp2_hit' then sym || ' hit TP2'
      when 'tp3_hit' then sym || ' hit TP3'
      when 'stopped' then sym || ' stopped out'
      else sym || ' expired'
    end;
    nbody := case new.kind
      when 'tp1_hit' then 'Consider moving your stop to entry.'
      when 'tp2_hit' then 'Second target reached.'
      when 'tp3_hit' then 'All targets reached.'
      when 'stopped' then 'Signal closed at stop loss.'
      else 'Signal expired.'
    end;
  else
    return new;
  end if;

  payload := jsonb_build_object('pathname', '/signal/[id]', 'params', jsonb_build_object('id', sig.id));

  insert into notification_log (user_id, kind, ref_id, status, title, body, data)
  select w.user_id, nkind, sig.id, 'pending', ntitle, nbody, payload
  from watchlist_items w
  join notification_settings ns on ns.user_id = w.user_id
  where w.asset_id = sig.asset_id
    and exists (
      select 1 from user_markets um join assets a on a.id = sig.asset_id
      where um.user_id = w.user_id and um.asset_class = a.asset_class
    )
    and ((nkind = 'new_signal' and ns.new_signals) or (nkind = 'signal_update' and ns.signal_updates))
    and (
      select count(*) from notification_log nl
      where nl.user_id = w.user_id
        and nl.status in ('pending', 'sent')
        and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    ) < cap;

  return new;
end $$;

revoke all on function queue_signal_event_notifications() from public, anon, authenticated;
