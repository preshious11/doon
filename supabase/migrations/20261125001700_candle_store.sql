-- Candle store (Part A). Server-side only: the app never reads this table and no client policy exists.
-- Prices from these providers are used to calculate signals and to track outcomes; they are not displayed.

create table candles (
  asset_id uuid not null references assets(id) on delete cascade,
  timeframe timeframe not null,
  open_time timestamptz not null,
  open numeric(28, 10) not null,
  high numeric(28, 10) not null,
  low numeric(28, 10) not null,
  close numeric(28, 10) not null,
  volume numeric(28, 4),
  source text not null,
  is_final boolean not null default false,
  fetched_at timestamptz not null default now(),
  primary key (asset_id, timeframe, open_time),
  constraint candle_shape check (high >= low and high >= greatest(open, close) and low <= least(open, close))
);
-- "Latest N candles per asset and timeframe".
create index candles_latest on candles (asset_id, timeframe, open_time desc) where is_final;
alter table candles enable row level security;
revoke all on candles from anon, authenticated;

-- ETF proxies. An index, silver or oil has no free real-time source, so a listed ETF stands in for it. The asset
-- is renamed to the ETF so the app never shows an index or futures name for a price that is really the ETF's.
alter table assets add column kind text not null default 'spot' check (kind in ('spot', 'proxy'));
alter table assets add column proxy_of text;
alter table assets add column is_stale boolean not null default false;
alter table assets add column stale_reason text;

update assets set symbol = 'SPY', name = 'SPDR S&P 500 ETF', kind = 'proxy', proxy_of = 'S&P 500', quote_provider = 'twelvedata',
  quote_symbol = 'SPY', tv_symbol = 'AMEX:SPY', price_decimals = 2, currency_symbol = '$', shows_currency_symbol = true,
  quote_delay_minutes = 0, news_keywords = '{s&p 500,s&p,spx,spy}' where symbol = 'US500';
update assets set symbol = 'DIA', name = 'SPDR Dow Jones Industrial Average ETF', kind = 'proxy', proxy_of = 'Dow Jones 30', quote_provider = 'twelvedata',
  quote_symbol = 'DIA', tv_symbol = 'AMEX:DIA', price_decimals = 2, currency_symbol = '$', shows_currency_symbol = true,
  quote_delay_minutes = 0, news_keywords = '{dow jones,dow,dia}' where symbol = 'US30';
update assets set symbol = 'QQQ', name = 'Invesco QQQ Trust', kind = 'proxy', proxy_of = 'Nasdaq 100', quote_provider = 'twelvedata',
  quote_symbol = 'QQQ', tv_symbol = 'NASDAQ:QQQ', price_decimals = 2, currency_symbol = '$', shows_currency_symbol = true,
  quote_delay_minutes = 0, news_keywords = '{nasdaq,qqq}' where symbol = 'NAS100';
update assets set symbol = 'SLV', name = 'iShares Silver Trust', kind = 'proxy', proxy_of = 'Silver', quote_provider = 'twelvedata',
  quote_symbol = 'SLV', tv_symbol = 'AMEX:SLV', news_keywords = '{silver,slv}' where symbol = 'XAG/USD';
update assets set symbol = 'USO', name = 'United States Oil Fund', kind = 'proxy', proxy_of = 'WTI crude oil', quote_provider = 'twelvedata',
  quote_symbol = 'USO', tv_symbol = 'AMEX:USO', news_keywords = '{crude,oil,wti,uso}' where symbol = 'USOIL';
update assets set quote_delay_minutes = 0 where asset_class in ('stock', 'index');

-- Two more proxies named in the plan.
insert into assets (symbol, name, asset_class, price_decimals, currency_symbol, shows_currency_symbol, tv_symbol, quote_provider, quote_symbol, kind, proxy_of, news_keywords)
values
  ('IWM', 'iShares Russell 2000 ETF', 'index', 2, '$', true, 'AMEX:IWM', 'twelvedata', 'IWM', 'proxy', 'Russell 2000', '{russell 2000,iwm}'),
  ('BNO', 'United States Brent Oil Fund', 'commodity', 2, '$', true, 'AMEX:BNO', 'twelvedata', 'BNO', 'proxy', 'Brent crude oil', '{brent,bno}');
insert into latest_prices (asset_id, price, change_24h_pct, is_sample)
select id, 0, 0, true from assets where symbol in ('IWM', 'BNO');

-- What each provider's free terms allow. "verify before launch" means a person must read the current terms.
create table provider_notes (
  provider text primary key,
  allows_calculation boolean not null,
  allows_display boolean not null,
  attribution text,
  verify_before_launch boolean not null default true,
  notes text not null
);
alter table provider_notes enable row level security;
revoke all on provider_notes from anon, authenticated;
insert into provider_notes values
  ('binance', true, true, null, true, 'Public market data, no key. 6,000 request weight per minute per IP; 429 and 418 must be honoured. Endpoints may be region-blocked from some hosts. Check the market-data terms before showing prices commercially.'),
  ('bybit', true, true, null, true, 'Public market data, no key. About 600 requests per 5 seconds per IP; a breach gives 403 and a wait of at least 10 minutes. Fallback for Binance only.'),
  ('twelvedata', true, false, null, true, 'Basic plan: 8 credits a minute, 800 a day. The free plan lists internal, non-display use, so these prices feed signal calculation only and are not shown to users. Confirm before launch.'),
  ('frankfurter', true, true, null, true, 'No key, no quotas, daily reference rates (European Central Bank based). Used for FX and metal sanity checks only. No uptime guarantee.');

insert into provider_limits (provider, per_minute, per_day, reserve_pct) values
  ('binance', 3000, 1000000, 0),
  ('bybit', 1500, 1000000, 0),
  ('frankfurter', 30, 5000, 0);

-- US exchange holidays. Early closes (for example the day after Thanksgiving) are not modelled.
create table us_market_holidays (day date primary key, name text not null);
alter table us_market_holidays enable row level security;
revoke all on us_market_holidays from anon, authenticated;
insert into us_market_holidays values
  ('2026-01-01', 'New Year''s Day'), ('2026-01-19', 'Martin Luther King Jr. Day'), ('2026-02-16', 'Presidents Day'),
  ('2026-04-03', 'Good Friday'), ('2026-05-25', 'Memorial Day'), ('2026-06-19', 'Juneteenth'), ('2026-07-03', 'Independence Day (observed)'),
  ('2026-09-07', 'Labor Day'), ('2026-11-26', 'Thanksgiving'), ('2026-12-25', 'Christmas Day'),
  ('2027-01-01', 'New Year''s Day'), ('2027-01-18', 'Martin Luther King Jr. Day'), ('2027-02-15', 'Presidents Day'),
  ('2027-03-26', 'Good Friday'), ('2027-05-31', 'Memorial Day'), ('2027-06-18', 'Juneteenth (observed)'),
  ('2027-07-05', 'Independence Day (observed)'), ('2027-09-06', 'Labor Day'), ('2027-11-25', 'Thanksgiving'),
  ('2027-12-24', 'Christmas Day (observed)');

-- Is the market for this kind of asset open at a moment? Stocks and ETF proxies use exchange hours and holidays;
-- forex and spot metals run Sunday 17:00 to Friday 17:00 New York time; crypto never closes.
create function market_open_at(p_class text, p_kind text, at timestamptz) returns boolean
language sql stable as $$
  select case
    when p_class = 'crypto' then true
    when p_class = 'stock' or p_kind = 'proxy' then
      extract(isodow from at at time zone 'America/New_York') <= 5
      and (at at time zone 'America/New_York')::time >= time '09:30'
      and (at at time zone 'America/New_York')::time < time '16:00'
      and not exists (select 1 from us_market_holidays h where h.day = (at at time zone 'America/New_York')::date)
    else
      case extract(isodow from at at time zone 'America/New_York')
        when 6 then false
        when 7 then (at at time zone 'America/New_York')::time >= time '17:00'
        when 5 then (at at time zone 'America/New_York')::time < time '17:00'
        else true
      end
  end
$$;

-- The old two-argument version used by the previous price job.
create or replace function market_is_open(asset_class text, at timestamptz default now()) returns boolean
language sql stable as $$ select market_open_at(asset_class, 'spot', at) $$;

create function tf_interval(tf timeframe) returns interval language sql immutable as $$
  select case tf when '15m' then interval '15 minutes' when '1h' then interval '1 hour'
                 when '4h' then interval '4 hours' else interval '1 day' end
$$;

-- Store candles idempotently. rows: [{t: ISO time, o, h, l, c, v}]. The forming candle is stored as not final and a
-- final candle is never overwritten by a non-final copy. Re-sending the same rows changes nothing.
create function upsert_candles(p_asset uuid, p_tf timeframe, p_source text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  a assets;
  n int;
begin
  select * into a from assets where id = p_asset;
  with incoming as (
    select (r ->> 't')::timestamptz t, (r ->> 'o')::numeric o, (r ->> 'h')::numeric h,
           (r ->> 'l')::numeric l, (r ->> 'c')::numeric c, nullif(r ->> 'v', '')::numeric v
    from jsonb_array_elements(p_rows) r
  ), ins as (
    insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final, fetched_at)
    select p_asset, p_tf, t, o, h, l, c, v, p_source,
      -- Final once its period has ended, or once the market has closed and the candle is not the current one.
      (t + tf_interval(p_tf) <= now()) or (not market_open_at(a.asset_class::text, a.kind, now()) and t + interval '5 minutes' < now()),
      now()
    from incoming
    where h >= l and h >= greatest(o, c) and l <= least(o, c)
    on conflict (asset_id, timeframe, open_time) do update
      set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume,
          source = excluded.source, is_final = candles.is_final or excluded.is_final, fetched_at = now()
      where not candles.is_final
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function upsert_candles(uuid, timeframe, text, jsonb) from public, anon, authenticated;

-- Provider response parsers, kept apart so they can be tested with fixtures.
create function parse_binance(body jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    't', to_char(to_timestamp((k ->> 0)::bigint / 1000.0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', k ->> 1, 'h', k ->> 2, 'l', k ->> 3, 'c', k ->> 4, 'v', k ->> 5)), '[]'::jsonb)
  from jsonb_array_elements(body) k
$$;

create function parse_bybit(body jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    't', to_char(to_timestamp((k ->> 0)::bigint / 1000.0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', k ->> 1, 'h', k ->> 2, 'l', k ->> 3, 'c', k ->> 4, 'v', k ->> 5) order by (k ->> 0)::bigint), '[]'::jsonb)
  from jsonb_array_elements(body -> 'result' -> 'list') k
$$;

-- Twelve Data returns {"values": [{"datetime": "...", "open": ...}]}. Daily bars carry a date only.
create function parse_twelvedata(body jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    't', replace(case when length(v ->> 'datetime') = 10 then (v ->> 'datetime') || ' 00:00:00' else v ->> 'datetime' end, ' ', 'T') || 'Z',
    'o', v ->> 'open', 'h', v ->> 'high', 'l', v ->> 'low', 'c', v ->> 'close', 'v', v ->> 'volume') order by v ->> 'datetime'), '[]'::jsonb)
  from jsonb_array_elements(body -> 'values') v
$$;

-- Forex and metals trade around the clock on weekdays, so 4-hour candles are built from the hourly ones
-- (aligned to 00:00 UTC) instead of costing extra credits.
create function build_derived_4h(p_asset uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with src as (
    select to_timestamp(floor(extract(epoch from open_time) / 14400) * 14400) bucket, open_time, open, high, low, close, volume
    from candles where asset_id = p_asset and timeframe = '1h' and open_time > now() - interval '40 days'
  ), agg as (
    select bucket,
      (array_agg(open order by open_time))[1] o, max(high) h, min(low) l, (array_agg(close order by open_time desc))[1] c,
      sum(volume) v, count(*) bars
    from src group by bucket
  ), ins as (
    insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source, is_final)
    select p_asset, '4h', bucket, o, h, l, c, v, 'derived', bucket + interval '4 hours' <= now() from agg
    on conflict (asset_id, timeframe, open_time) do update
      set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume,
          is_final = candles.is_final or excluded.is_final, fetched_at = now()
      where not candles.is_final
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function build_derived_4h(uuid) from public, anon, authenticated;

-- Retention: 15m for 30 days, 1h for 1 year, 4h and 1d for 5 years.
create function prune_candles() returns void language sql security definer set search_path = public as $$
  delete from candles where (timeframe = '15m' and open_time < now() - interval '30 days')
    or (timeframe = '1h' and open_time < now() - interval '1 year')
    or (timeframe in ('4h', '1d') and open_time < now() - interval '5 years');
$$;
revoke all on function prune_candles() from public, anon, authenticated;
select cron.schedule('prune-candles', '17 3 * * *', $$select prune_candles()$$);
