-- A signal ends when its market closes. Stocks and indexes close each trading day, forex and commodities for the weekend. Crypto never closes, so it is left alone.
-- Any open signal published before the most recent close of its market is closed at that close, at the last price of that session.
-- Before, such a signal stayed open until the next session, kept its old price, and blocked a fresh signal on the same asset.

-- The most recent moment before p_at at which this market went from open to closed (to the minute, found in 5-minute steps, looking back 8 days). Null if none.
create or replace function last_market_close(p_class text, p_kind text, p_at timestamptz) returns timestamptz
language plpgsql stable as $$
declare t timestamptz := date_trunc('minute', p_at) - make_interval(mins => (extract(minute from p_at)::int % 5)); nxt boolean := market_open_at(p_class, p_kind, t); prev boolean;
begin
  for i in 1..2304 loop
    prev := market_open_at(p_class, p_kind, t - interval '5 minutes');
    if prev and not nxt then return t; end if;
    nxt := prev; t := t - interval '5 minutes';
  end loop;
  return null;
end $$;

create or replace function close_signals_at_market_close() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; lc timestamptz; price numeric; n int := 0; cache jsonb := '{}'::jsonb; ck text;
begin
  for s in select sg.id, sg.asset_id, sg.published_at, sg.entry_reached_at, a.asset_class::text as cls, a.kind
           from signals sg join assets a on a.id = sg.asset_id
           where not sg.is_sample and sg.status in ('active', 'tp1_hit', 'tp2_hit') and a.asset_class::text <> 'crypto' loop
    ck := s.cls || '|' || s.kind;
    if cache ? ck then lc := nullif(cache ->> ck, '')::timestamptz;
    else lc := last_market_close(s.cls, s.kind, now()); cache := cache || jsonb_build_object(ck, lc); end if;
    if lc is null or s.published_at >= lc then continue; end if;
    select close into price from candles where asset_id = s.asset_id and is_final and open_time < lc order by open_time desc limit 1;
    if s.entry_reached_at is not null and price is not null then
      perform close_signal(s.id, 'expired', 'expired', price, lc, 'Closed when its market closed.');
    else
      perform close_signal(s.id, 'cancelled', 'cancelled', null, lc, 'not entered: its market closed before entry was reached.');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function close_signals_at_market_close() from public, anon, authenticated;
revoke all on function last_market_close(text, text, timestamptz) from public, anon, authenticated;

select cron.schedule('close-at-market-close', '* * * * *', $$select close_signals_at_market_close()$$);
