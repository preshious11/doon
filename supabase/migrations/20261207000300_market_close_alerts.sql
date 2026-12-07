-- Tells people when a market closes: US stocks and indexes each trading day, forex and commodities for the week.
-- Crypto never closes, so it never gets one. It uses the existing market alert and push pipeline, so the same user settings, daily cap and opt-out apply.

alter table market_alerts drop constraint if exists market_alerts_kind_check;
alter table market_alerts add constraint market_alerts_kind_check
  check (kind in ('sharp_move', 'broad_move', 'economic_event', 'feed_health', 'market_close'));

create or replace function announce_market_closes(p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  g record; kind_of text; was_open boolean; is_open boolean; nxt timestamptz; t timestamptz;
  label text; period text; hl text; body text; dkey text; aid uuid; made int := 0;
begin
  for g in select * from (values
      ('US stock markets', array['stock', 'index']),
      ('Forex and commodity markets', array['forex', 'commodity'])
    ) v(name, classes) loop
    select a.kind into kind_of from assets a where a.is_active and a.asset_class::text = any(g.classes) limit 1;
    if kind_of is null then continue; end if;
    was_open := market_open_at(g.classes[1], kind_of, p_at - interval '10 minutes');
    is_open := market_open_at(g.classes[1], kind_of, p_at);
    if not was_open or is_open then continue; end if;

    -- When it opens again.
    nxt := null; t := date_trunc('hour', p_at);
    for i in 1..576 loop
      t := t + interval '15 minutes';
      if market_open_at(g.classes[1], kind_of, t) then nxt := t; exit; end if;
    end loop;

    period := case when extract(isodow from p_at at time zone 'America/New_York') = 5 then 'week' else 'day' end;
    hl := g.name || ' closed for the ' || period || '.';
    body := case when nxt is null then 'Prices do not update while it is closed.'
                 else 'Prices do not update while it is closed. It opens again ' || trim(to_char(nxt at time zone 'America/New_York', 'FMDay')) || ' at ' || to_char(nxt at time zone 'America/New_York', 'HH24:MI') || ' New York time.' end;
    dkey := 'market_close:' || g.classes[1] || ':' || to_char(p_at at time zone 'America/New_York', 'YYYY-MM-DD');

    insert into market_alerts (asset_class, kind, severity, headline, body, dedupe_key, affected_classes, expires_at, is_sample, created_at)
    values (g.classes[1]::asset_class, 'market_close', 'notable', hl, body, dkey, (select array_agg(c::asset_class) from unnest(g.classes) c),
            p_at + interval '12 hours', false, p_at)
    on conflict (dedupe_key) do nothing
    returning id into aid;
    if aid is not null then
      perform queue_alert_notifications(aid, (select array_agg(c::asset_class) from unnest(g.classes) c));
      made := made + 1;
    end if;
  end loop;
  return made;
end $$;
revoke all on function announce_market_closes(timestamptz) from public, anon, authenticated;

select cron.schedule('announce-market-closes', '*/5 * * * *', $$select announce_market_closes()$$);
