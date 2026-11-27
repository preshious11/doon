-- Live entry detection for crypto.
-- An entry is the close of the candle that triggered the signal, so it is almost the price at publish. The outcome worker only
-- looked at candles that open after publication, so "entry reached" arrived one to two hours late and could be wrong by then.
--   * A check every minute compares fresh live prices with each waiting crypto signal's entry zone (entry +/- entry_zone_atr x ATR).
--   * The "new signal" push says whether price is in the zone now ("Enter now ...") or the person should wait for it to return.
--   * An "Entry reached" push is sent only when the live check sees price come back to the zone after the first 10 minutes.
--   * Candle-based entry events are bookkeeping only and never push.
-- Stocks, indices, forex and commodities have no live price here (provider terms), so their push gives the entry level only.

insert into vetting_settings (key, value, asset_class) select 'entry_zone_atr', '0.25', null
where not exists (select 1 from vetting_settings where key = 'entry_zone_atr' and asset_class is null);

create function check_live_entries() returns int
language plpgsql security definer set search_path = public as $$
declare
  s record; zone numeric; n int := 0;
begin
  for s in
    select sg.id, sg.entry_price, sg.stop_loss, lp.price, a.id as asset_id
    from signals sg
    join assets a on a.id = sg.asset_id
    join latest_prices lp on lp.asset_id = a.id
    where not sg.is_sample and sg.status = 'active' and sg.entry_reached_at is null
      and a.asset_class = 'crypto' and not lp.is_sample and lp.price > 0
      and lp.fetched_at >= now() - interval '15 minutes'
  loop
    zone := vet_setting('entry_zone_atr', 'crypto') * abs(s.entry_price - s.stop_loss) / 1.5;
    if abs(s.price - s.entry_price) <= zone then
      update signals set entry_reached_at = now() where id = s.id and entry_reached_at is null;
      insert into signal_events (signal_id, kind, price, occurred_at, note) values (s.id, 'entry_reached', s.entry_price, now(), 'live price');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function check_live_entries() from public, anon, authenticated;
select cron.schedule('check-live-entries', '* * * * *', $$select check_live_entries()$$);

create or replace function queue_signal_event_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sig signals;
  sym text;
  dec int;
  cls asset_class;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 300);
  setup_cap int;
  nkind notification_kind;
  ntitle text;
  nbody text;
  payload jsonb;
  side text;
  levels text;
  live numeric;
  zone numeric;
begin
  select * into sig from signals where id = new.signal_id;
  if not found or sig.is_sample then return new; end if;

  select symbol, coalesce(price_decimals, 2), asset_class into sym, dec, cls from assets where id = sig.asset_id;
  setup_cap := coalesce(alert_setting('daily_new_setup_pushes', cls)::int, 5);
  side := initcap(sig.direction::text);
  levels := 'Stop ' || round(sig.stop_loss::numeric, dec)::text || ' · TP1 ' || round(sig.tp1::numeric, dec)::text;

  -- Live price is only used for crypto and only when it is fresh.
  if cls = 'crypto' then
    select lp.price into live from latest_prices lp
    where lp.asset_id = sig.asset_id and not lp.is_sample and lp.price > 0 and lp.fetched_at >= now() - interval '15 minutes';
  end if;
  zone := vet_setting('entry_zone_atr', cls) * abs(sig.entry_price - sig.stop_loss) / 1.5;

  if new.kind = 'published' then
    nkind := 'new_signal';
    ntitle := 'New ' || side || ' setup: ' || sym;
    if live is not null and abs(live - sig.entry_price) <= zone then
      nbody := 'Enter now near ' || round(sig.entry_price::numeric, dec)::text || ' (price ' || round(live::numeric, dec)::text || '). ' || levels || '.';
    elsif live is not null then
      nbody := 'Wait for price to return to ' || round(sig.entry_price::numeric, dec)::text || ' (now ' || round(live::numeric, dec)::text || '). ' || levels || '. We will alert you.';
    else
      nbody := 'Entry near ' || round(sig.entry_price::numeric, dec)::text || '. ' || levels || '.';
    end if;
  elsif new.kind = 'entry_reached' then
    -- Only a live sighting that is not simply the moment of publication is worth a push.
    if new.note is distinct from 'live price' or new.occurred_at < sig.published_at + interval '10 minutes' then return new; end if;
    nkind := 'new_signal';
    ntitle := 'Entry reached: ' || sym || ' ' || side;
    nbody := 'Price is back at the entry' || case when live is not null then ' (now ' || round(live::numeric, dec)::text || ')' else '' end
      || '. Entry ' || round(sig.entry_price::numeric, dec)::text || ' · ' || levels || '.';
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
    ) < cap
    and (
      new.kind <> 'published'
      or (
        select count(*) from notification_log nl
        join signals ns2 on ns2.id = nl.ref_id
        join assets na on na.id = ns2.asset_id
        where nl.user_id = um.user_id and nl.title like 'New %' and na.asset_class = cls
          and nl.status in ('pending', 'sent')
          and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
      ) < setup_cap
    );

  return new;
end $$;
revoke all on function queue_signal_event_notifications() from public, anon, authenticated;
