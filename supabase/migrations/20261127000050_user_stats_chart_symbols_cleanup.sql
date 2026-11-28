-- 1. Statistics belong to the person, not the platform. A user's record counts only signals published after they joined,
--    in the markets they trade. The platform-wide view is kept for staff as signal_stats_global.
alter view signal_stats rename to signal_stats_global;
revoke all on signal_stats_global from anon, authenticated;

create view signal_stats as
  with periods(period, span) as (
    values ('7d'::text, interval '7 days'), ('30d'::text, interval '30 days'), ('all'::text, interval '1000 years')
  ), me as (
    select p.id, p.created_at as joined_at from profiles p where p.id = auth.uid()
  ), real_closed as (
    select s.id, a.asset_class::text as asset_class, a.symbol, s.closed_at,
           (s.highest_tp >= 1 or s.status = 'tp3_hit') as is_win,
           (s.status = 'stopped' and s.highest_tp = 0) as is_loss,
           (s.status = 'expired' and s.highest_tp = 0) as is_expired,
           coalesce(s.result_r, 0::numeric) as result_r
    from signals s
    join assets a on a.id = s.asset_id
    join me on s.published_at >= me.joined_at
    where not s.is_sample
      and s.status in ('tp3_hit', 'stopped', 'expired')
      and s.closed_at is not null
      and a.asset_class in (select um.asset_class from user_markets um where um.user_id = me.id)
  ), bucketed as (
    select p.period,
           coalesce(rc.asset_class, 'all') as asset_class,
           coalesce(rc.symbol, 'all') as symbol,
           count(rc.id)::integer as closed_count,
           (count(*) filter (where rc.is_win))::integer as wins,
           (count(*) filter (where rc.is_loss))::integer as losses,
           (count(*) filter (where rc.is_expired))::integer as expired_count,
           round(count(*) filter (where rc.is_win)::numeric / nullif(count(*) filter (where rc.is_win or rc.is_loss), 0)::numeric * 100, 1) as win_rate,
           round(coalesce(sum(rc.result_r), 0), 2) as net_r,
           round(avg(rc.result_r), 2) as avg_r
    from periods p
    join real_closed rc on rc.closed_at >= (now() - p.span)
    group by grouping sets ((p.period), (p.period, rc.asset_class), (p.period, rc.asset_class, rc.symbol))
  )
  select period, asset_class, symbol, closed_count, wins, losses, expired_count, win_rate, net_r, avg_r from bucketed;

revoke all on signal_stats from anon;
grant select on signal_stats to authenticated;

-- 2. Every asset has a chart. Charts use TradingView symbols; fill the missing ones and keep new assets covered.
update assets set tv_symbol = 'BINANCE:' || upper(quote_symbol) where tv_symbol is null and asset_class = 'crypto' and quote_symbol is not null;
update assets set tv_symbol = 'FX:' || replace(symbol, '/', '') where tv_symbol is null and asset_class = 'forex';
update assets set tv_symbol = 'NASDAQ:' || symbol where tv_symbol is null and symbol in ('AMD', 'NFLX');
update assets set tv_symbol = 'NYSE:' || symbol where tv_symbol is null and symbol in ('DIS', 'JPM', 'V');
update assets set tv_symbol = 'AMEX:' || symbol where tv_symbol is null and symbol in ('EWG', 'EWJ', 'EWU');

create function default_tv_symbol() returns trigger language plpgsql set search_path = public as $$
begin
  if new.tv_symbol is null then
    if new.asset_class = 'crypto' and new.quote_symbol is not null then
      new.tv_symbol := 'BINANCE:' || upper(new.quote_symbol);
    elsif new.asset_class = 'forex' then
      new.tv_symbol := 'FX:' || replace(new.symbol, '/', '');
    elsif new.kind = 'proxy' then
      new.tv_symbol := 'AMEX:' || new.symbol;
    end if;
  end if;
  return new;
end $$;
create trigger assets_default_tv_symbol before insert or update of tv_symbol on assets
  for each row execute function default_tv_symbol();

-- 3. Twelve Data's free plan cannot serve spot silver, oil or copper and gas. Silver, WTI and Brent already have ETF
--    proxies (SLV, USO, BNO); copper and natural gas become proxies too, and the dead spot duplicates are retired.
update assets set is_active = false where symbol in ('XAG/USD', 'WTI/USD', 'BRENT/USD');
update assets set symbol = 'CPER', name = 'United States Copper Index Fund', kind = 'proxy', proxy_of = 'Copper', quote_symbol = 'CPER',
  tv_symbol = 'AMEX:CPER', news_keywords = '{copper,cper}' where symbol = 'HG/USD';
update assets set symbol = 'UNG', name = 'United States Natural Gas Fund', kind = 'proxy', proxy_of = 'Natural gas', quote_symbol = 'UNG',
  tv_symbol = 'AMEX:UNG', news_keywords = '{natural gas,ung}' where symbol = 'NG/USD';
update latest_prices set price = 0, change_24h_pct = 0, is_sample = true where asset_id in (select id from assets where symbol in ('CPER', 'UNG'));
update assets set is_stale = false, stale_reason = null where symbol in ('CPER', 'UNG');

-- 4. Pairs that stopped trading must not sit in the app as stale assets that can never signal or chart.
create function deactivate_dead_assets() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with dead as (
    select a.id from assets a
    where a.is_active and a.asset_class = 'crypto' and a.quote_provider = 'binance'
      and coalesce((select max(c.open_time) from candles c where c.asset_id = a.id and c.timeframe = '1h' and c.is_final), '-infinity')
          < now() - interval '14 days'
      and a.created_at < now() - interval '3 days'
  ), upd as (
    update assets set is_active = false, stale_reason = 'no candles for 14 days; retired' where id in (select id from dead) returning 1
  ) select count(*) into n from upd;
  return n;
end $$;
revoke all on function deactivate_dead_assets() from public, anon, authenticated;
select deactivate_dead_assets();
select cron.schedule('retire-dead-assets', '30 3 * * *', $$select deactivate_dead_assets()$$);

-- 5. Duplicate vetting settings made the effective value ambiguous. Keep the newest of each and forbid repeats.
delete from vetting_settings v using vetting_settings w
where v.key = w.key and coalesce(v.asset_class::text, '') = coalesce(w.asset_class::text, '')
  and (v.updated_at, v.id) < (w.updated_at, w.id);
create unique index vetting_settings_key_default on vetting_settings (key) where asset_class is null;
create unique index vetting_settings_key_class on vetting_settings (key, asset_class) where asset_class is not null;

-- 6. Only the transparent candle rules create signals. External technical readings may refresh a reference price but
--    never invent levels: the old path fell back to an ATR of 1.5% of price when candles were missing.
create or replace function upsert_external_quote_and_candidate(p_asset_id uuid, p_price numeric, p_change_pct numeric default null,
  p_direction direction default null, p_rule text default null, p_rationale text default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_price is not null and p_price > 0 then
    insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, checked_at, is_sample)
    values (p_asset_id, p_price, p_change_pct, now(), now(), false)
    on conflict (asset_id) do update set
      price = excluded.price,
      change_24h_pct = coalesce(excluded.change_24h_pct, latest_prices.change_24h_pct),
      fetched_at = now(), checked_at = now(), is_sample = false;
  end if;
  return null;
end $$;
revoke all on function upsert_external_quote_and_candidate(uuid, numeric, numeric, direction, text, text) from public, anon, authenticated;

-- 7. Gemini enrichment keeps a count so one failing signal cannot block the queue forever.
alter table signals add column if not exists ai_attempts int not null default 0;
