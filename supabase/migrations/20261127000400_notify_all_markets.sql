-- Everyone gets notified about every signal in the markets they trade. The watchlist plays no part. The daily cap is
-- only a high safety limit against a runaway loop, not a way of choosing which signals people see.
-- An "Entry reached" alert and later updates go to people who were told about the setup.
update alert_settings set value = '300' where key = 'daily_push_cap' and asset_class is null;

create or replace function queue_signal_event_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sig signals;
  sym text;
  dec int;
  cls asset_class;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 300);
  nkind notification_kind;
  ntitle text;
  nbody text;
  payload jsonb;
  side text;
  levels text;
begin
  select * into sig from signals where id = new.signal_id;
  if not found or sig.is_sample then return new; end if;

  select symbol, coalesce(price_decimals, 2), asset_class into sym, dec, cls from assets where id = sig.asset_id;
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
  select um.user_id, nkind, sig.id, 'pending', ntitle, nbody, payload
  from user_markets um
  join notification_settings ns on ns.user_id = um.user_id
  where um.asset_class = cls
    and ((nkind = 'new_signal' and ns.new_signals) or (nkind = 'signal_update' and ns.signal_updates))
    and (
      new.kind = 'published'
      or exists (select 1 from notification_log p where p.user_id = um.user_id and p.ref_id = sig.id and p.status in ('pending', 'sent'))
    )
    and (
      select count(*) from notification_log nl
      where nl.user_id = um.user_id
        and nl.status in ('pending', 'sent')
        and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    ) < cap;

  return new;
end $$;

revoke all on function queue_signal_event_notifications() from public, anon, authenticated;
