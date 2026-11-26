-- Candle ingestion (Part A). Every minute one job works out which candles have just closed and fetches only what
-- is missing: Binance for crypto (Bybit when Binance is paused or refuses), Twelve Data for forex, gold, stocks and
-- the ETF proxies. Every call goes through the quota ledger first; a refusal pauses that provider and nothing retries.

create table ingest_requests (
  request_id bigint primary key,
  provider text not null,
  timeframe timeframe not null,
  targets jsonb not null,           -- [{asset_id, symbol}]
  sent_at timestamptz not null default now(),
  done boolean not null default false
);
create index ingest_requests_recent on ingest_requests (sent_at);
alter table ingest_requests enable row level security;
revoke all on ingest_requests from anon, authenticated;

-- The open time of the next candle that should exist for an asset, or null when none are stored yet.
create function next_candle_slot(p_asset uuid, p_tf timeframe) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare
  a assets;
  last_open timestamptz;
  slot timestamptz;
begin
  select * into a from assets where id = p_asset;
  select max(open_time) into last_open from candles where asset_id = p_asset and timeframe = p_tf and is_final;
  if last_open is null then return null; end if;
  if a.asset_class = 'crypto' then return last_open + tf_interval(p_tf); end if;
  if p_tf = '1d' then
    -- The next calendar day the market trades.
    select d::timestamptz into slot
    from generate_series((last_open at time zone 'UTC')::date + 1, (last_open at time zone 'UTC')::date + 10, interval '1 day') d
    where extract(isodow from d) <= 5
      and (a.asset_class <> 'stock' and a.kind <> 'proxy' or not exists (select 1 from us_market_holidays h where h.day = d::date))
    order by d limit 1;
    return slot at time zone 'UTC';
  end if;
  select t into slot
  from generate_series(last_open + tf_interval(p_tf), last_open + interval '10 days', tf_interval(p_tf)) t
  where market_open_at(a.asset_class::text, a.kind, t)
  order by t limit 1;
  return slot;
end $$;

-- A candle is due once its period has ended, plus a little random jitter so assets do not all fall due together.
create function candle_is_due(p_asset uuid, p_tf timeframe) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare slot timestamptz;
begin
  slot := next_candle_slot(p_asset, p_tf);
  if slot is null then return true; end if;
  return now() >= slot + tf_interval(p_tf) + make_interval(secs => 3 + random() * 20);
end $$;

-- Mark assets whose candles have stopped arriving. A stale asset cannot produce a new signal.
create function refresh_staleness() returns void
language plpgsql security definer set search_path = public as $$
declare a record; newest timestamptz; stale boolean; why text;
begin
  for a in select id, asset_class, kind, quote_provider from assets where is_active and quote_provider in ('binance', 'twelvedata') loop
    select max(open_time) into newest from candles where asset_id = a.id and timeframe = '1h' and is_final;
    stale := false; why := null;
    if newest is null then
      stale := true; why := 'no candles stored yet';
    elsif market_open_at(a.asset_class::text, a.kind, now()) and market_open_at(a.asset_class::text, a.kind, now() - interval '3 hours')
          and newest < now() - interval '3 hours' then
      stale := true; why := 'latest hourly candle is older than 3 hours while the market is open';
    end if;
    update assets set is_stale = stale, stale_reason = why where id = a.id and (is_stale <> stale or stale_reason is distinct from why);
  end loop;
end $$;

create or replace function ingest_candles() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  td_key text;
  pending record;
  body jsonb;
  target jsonb;
  item jsonb;
  rows jsonb;
  a record;
  tf timeframe;
  tfs timeframe[];
  last_open timestamptz;
  request bigint;
  chosen text;
  start_ms bigint;
  want int;
  granted int;
  issued int := 0;
  group_tf record;
  symbols text;
  batch jsonb;
  newest_close numeric;
  day_ago_close numeric;
begin
  select value into td_key from app_secrets where key = 'twelvedata_api_key';

  -- 1. Store what earlier requests brought back.
  for pending in
    select r.request_id, r.provider, r.timeframe, r.targets, h.content, h.status_code
    from ingest_requests r join net._http_response h on h.id = r.request_id
    where not r.done
  loop
    begin body := pending.content::jsonb; exception when others then body := null; end;
    if pending.status_code in (418, 429) or (pending.provider = 'bybit' and pending.status_code = 403)
       or (pending.provider = 'twelvedata' and body ->> 'code' in ('401', '403', '429')) then
      -- Honour the refusal: stop this provider, never retry in a loop.
      perform pause_provider(pending.provider,
        case when pending.provider = 'twelvedata' and coalesce(body ->> 'message', '') ilike '%day%'
               then ceil(extract(epoch from (date_trunc('day', now() at time zone 'UTC') + interval '1 day') - (now() at time zone 'UTC')) / 60)::int
             when pending.provider = 'binance' and pending.status_code = 418 then 120
             when pending.provider = 'bybit' then 15
             else 5 end,
        'HTTP ' || pending.status_code || ' ' || left(coalesce(body ->> 'message', body ->> 'msg', ''), 120));
    elsif pending.status_code = 200 and body is not null then
      for target in select * from jsonb_array_elements(pending.targets) loop
        rows := case pending.provider
          when 'binance' then case when jsonb_typeof(body) = 'array' then parse_binance(body) else '[]'::jsonb end
          when 'bybit' then case when body ->> 'retCode' = '0' then parse_bybit(body) else '[]'::jsonb end
          else parse_twelvedata(case when body ? 'values' then body else coalesce(body -> (target ->> 'symbol'), '{}'::jsonb) end)
        end;
        if jsonb_array_length(rows) > 0 then
          perform upsert_candles((target ->> 'asset_id')::uuid, pending.timeframe, pending.provider, rows);
          if pending.timeframe = '1h' then perform build_derived_4h((target ->> 'asset_id')::uuid)
            where exists (select 1 from assets x where x.id = (target ->> 'asset_id')::uuid and x.asset_class <> 'crypto' and x.kind = 'spot' and x.asset_class <> 'stock'); end if;
          -- Keep an internal reference price and 24-hour change from the newest candles. It is not displayed.
          select close into newest_close from candles where asset_id = (target ->> 'asset_id')::uuid and timeframe = '1h' order by open_time desc limit 1;
          select close into day_ago_close from candles where asset_id = (target ->> 'asset_id')::uuid and timeframe = '1h'
            and open_time <= now() - interval '24 hours' order by open_time desc limit 1;
          if newest_close is not null then
            update latest_prices set price = newest_close, fetched_at = now(), checked_at = now(), is_sample = false,
              change_24h_pct = case when day_ago_close > 0 then round(((newest_close / day_ago_close - 1) * 100)::numeric, 4) else change_24h_pct end
            where asset_id = (target ->> 'asset_id')::uuid;
          end if;
        end if;
      end loop;
    end if;
    update ingest_requests set done = true where request_id = pending.request_id;
  end loop;
  delete from ingest_requests where sent_at < now() - interval '2 days';

  -- 2. Crypto: one klines call per due asset and timeframe, Binance first and Bybit as the fallback.
  for a in select id, quote_symbol, asset_class from assets where is_active and quote_provider = 'binance' order by symbol loop
    foreach tf in array array['15m', '1h', '4h', '1d']::timeframe[] loop
      exit when issued >= 40;
      continue when exists (select 1 from ingest_requests r where r.timeframe = tf and r.targets @> jsonb_build_array(jsonb_build_object('asset_id', a.id))
                            and r.sent_at > now() - greatest(interval '2 minutes', least(tf_interval(tf) / 4, interval '15 minutes')));
      continue when not candle_is_due(a.id, tf);
      select max(open_time) into last_open from candles where asset_id = a.id and timeframe = tf and is_final;
      start_ms := case when last_open is null then null else (extract(epoch from last_open + tf_interval(tf)) * 1000)::bigint end;
      chosen := null;
      if (select paused_until is null or paused_until <= now() from provider_limits where provider = 'binance') and reserve_credits('binance', 2, 1) > 0 then
        chosen := 'binance';
        select net.http_get(url := 'https://data-api.binance.vision/api/v3/klines?symbol=' || upper(a.quote_symbol) || '&interval=' || tf::text ||
          coalesce('&startTime=' || start_ms, '') || '&limit=' || case when last_open is null then 300 else 100 end) into request;
      elsif (select paused_until is null or paused_until <= now() from provider_limits where provider = 'bybit') and reserve_credits('bybit', 1, 1) > 0 then
        chosen := 'bybit';
        select net.http_get(url := 'https://api.bybit.com/v5/market/kline?category=spot&symbol=' || upper(a.quote_symbol) ||
          '&interval=' || case tf when '15m' then '15' when '1h' then '60' when '4h' then '240' else 'D' end ||
          coalesce('&start=' || start_ms, '') || '&limit=' || case when last_open is null then 300 else 100 end) into request;
      end if;
      continue when chosen is null;
      insert into ingest_requests (request_id, provider, timeframe, targets)
      values (request, chosen, tf, jsonb_build_array(jsonb_build_object('asset_id', a.id, 'symbol', a.quote_symbol)));
      issued := issued + 1;
    end loop;
  end loop;

  -- 3. Twelve Data: forex, gold, stocks and ETF proxies. Hourly and daily candles, several symbols per call, Tier 1 first.
  if td_key is not null then
    for group_tf in select unnest(array['1h', '1d']::timeframe[]) tf loop
      batch := null;
      select jsonb_agg(jsonb_build_object('asset_id', d.id, 'symbol', d.quote_symbol, 'tier', d.tier) order by d.tier, d.id)
      into batch
      from (
        select a2.id, a2.quote_symbol,
          case when exists (select 1 from signals s where s.asset_id = a2.id and s.status in ('active', 'tp1_hit', 'tp2_hit'))
                 or exists (select 1 from watchlist_items w where w.asset_id = a2.id) then 1
               when exists (select 1 from signals s where s.asset_id = a2.id) then 2 else 3 end tier
        from assets a2
        where a2.is_active and a2.quote_provider = 'twelvedata'
          and not exists (select 1 from ingest_requests r where r.timeframe = group_tf.tf
                          and r.targets @> jsonb_build_array(jsonb_build_object('asset_id', a2.id))
                          and r.sent_at > now() - case when group_tf.tf = '1h' then interval '10 minutes' else interval '60 minutes' end)
          and candle_is_due(a2.id, group_tf.tf)
      ) d;
      continue when batch is null;
      want := least(jsonb_array_length(batch), 8);
      granted := reserve_credits('twelvedata', want, (batch -> 0 ->> 'tier')::int);
      continue when granted = 0;
      select jsonb_agg(e) into batch from (select e from jsonb_array_elements(batch) e limit granted) s;
      select string_agg(e ->> 'symbol', ',') into symbols from jsonb_array_elements(batch) e;
      select net.http_get(url := 'https://api.twelvedata.com/time_series?symbol=' || symbols ||
        '&interval=' || case when group_tf.tf = '1h' then '1h' else '1day' end ||
        '&outputsize=' || case when exists (select 1 from candles c where c.asset_id = (batch -> 0 ->> 'asset_id')::uuid and c.timeframe = group_tf.tf) then 30 else 300 end ||
        '&timezone=UTC&apikey=' || td_key) into request;
      insert into ingest_requests (request_id, provider, timeframe, targets) values (request, 'twelvedata', group_tf.tf, batch);
    end loop;
  end if;

  perform refresh_staleness();
end $$;

revoke all on function ingest_candles() from public, anon, authenticated;
revoke all on function next_candle_slot(uuid, timeframe), candle_is_due(uuid, timeframe), refresh_staleness() from public, anon, authenticated;

-- Candles replace the old price job. Prices from Twelve Data are not displayed, so the per-quote job is stopped.
select cron.unschedule('refresh-quotes');
select cron.schedule('ingest-candles', '* * * * *', $$select ingest_candles()$$);
