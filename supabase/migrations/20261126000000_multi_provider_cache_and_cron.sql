-- Multi-asset zero-licensing providers, aggressive TTL caching, AI enrichment flag, and Edge Function cron.

-- 1. AI enrichment flag on signals ------------------------------------------
alter table signals add column if not exists ai_enriched boolean not null default false;

-- 2. Provider limits, TTLs, and alert messages ------------------------------
alter table provider_limits add column if not exists ttl_minutes int not null default 15;
alter table provider_alerts add column if not exists message text;

update provider_limits set ttl_minutes = case provider
  when 'binance' then 5
  when 'bybit' then 5
  when 'twelvedata' then 15
  when 'frankfurter' then 60
  else ttl_minutes
end;

insert into provider_limits (provider, per_minute, per_day, reserve_pct, ttl_minutes) values
  ('freecryptoapi', 30, 10000, 10, 5),
  ('alphavantage', 5, 25, 20, 60),
  ('finnhub', 60, 50000, 10, 15)
on conflict (provider) do update set ttl_minutes = excluded.ttl_minutes;

insert into provider_notes (provider, allows_calculation, allows_display, attribution, verify_before_launch, notes) values
  ('freecryptoapi', true, true, null, true, 'FreeCryptoAPI free tier: polls live crypto quotes and technical.signal/rsi flags every 5-15 min.'),
  ('alphavantage', true, false, null, true, 'Alpha Vantage free tier: strict 25 requests/day cap; polled every 60-90 min for WTI, BRENT, XAU, and indicators.'),
  ('finnhub', true, false, null, true, 'Finnhub free tier: 60 calls/min; technical-indicator and quote endpoints for US stocks, ETFs, and major FX.')
on conflict (provider) do nothing;

-- 3. TTL cache helpers ------------------------------------------------------
create or replace function asset_cache_ttl(p_class asset_class) returns int
language sql immutable as $$
  select case p_class
    when 'crypto' then 5
    when 'commodity' then 60
    else 15
  end
$$;

create or replace function asset_needs_refresh(p_asset_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select lp.fetched_at < now() - make_interval(mins => asset_cache_ttl(a.asset_class))
     from assets a
     left join latest_prices lp on lp.asset_id = a.id
     where a.id = p_asset_id),
    true
  )
$$;

-- Log provider credit usage and optional warning alert (e.g., missing key or rate limit).
create or replace function record_provider_call(
  p_provider text,
  p_credits int default 1,
  p_alert_msg text default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare granted int := 0;
begin
  if p_alert_msg is not null then
    insert into provider_alerts (provider, day, level, message)
    values (p_provider, (now() at time zone 'UTC')::date, 0, left(p_alert_msg, 240))
    on conflict (provider, day, level) do update set message = excluded.message, raised_at = now();
    return false;
  end if;
  if p_credits <= 0 then return true; end if;
  granted := reserve_credits(p_provider, p_credits, 1);
  return granted >= p_credits;
end $$;

-- Store a cached quote and optionally submit a technical signal candidate for vetting.
create or replace function upsert_external_quote_and_candidate(
  p_asset_id uuid,
  p_price numeric,
  p_change_pct numeric default null,
  p_direction direction default null,
  p_rule text default null,
  p_rationale text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a assets;
  atr_val numeric;
  stop_dist numeric;
  sl numeric; tp1 numeric; tp2 numeric; tp3 numeric;
  c_id uuid;
begin
  select * into a from assets where id = p_asset_id;
  if not found then return null; end if;

  if p_price is not null and p_price > 0 then
    insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, checked_at, is_sample)
    values (p_asset_id, p_price, p_change_pct, now(), now(), false)
    on conflict (asset_id) do update set
      price = excluded.price,
      change_24h_pct = coalesce(excluded.change_24h_pct, latest_prices.change_24h_pct),
      fetched_at = now(),
      checked_at = now(),
      is_sample = false;
  end if;

  if p_direction is not null and p_price is not null and p_price > 0 then
    -- Derive ATR from recent 1h candles if available, else 1.5% of price.
    select avg(high - low) into atr_val
    from (select high, low from candles where asset_id = p_asset_id and timeframe = '1h' and is_final order by open_time desc limit 14) t;
    atr_val := coalesce(nullif(atr_val, 0), p_price * 0.015);
    stop_dist := atr_val * 1.5;

    if p_direction = 'buy' then
      sl := p_price - stop_dist;
      tp1 := p_price + stop_dist;
      tp2 := p_price + stop_dist * 2.0;
      tp3 := p_price + stop_dist * 3.0;
    else
      sl := p_price + stop_dist;
      tp1 := p_price - stop_dist;
      tp2 := p_price - stop_dist * 2.0;
      tp3 := p_price - stop_dist * 3.0;
    end if;

    insert into signal_candidates (
      asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3,
      timeframe, rule, candle_open_time, atr, rationale, source_ref
    ) values (
      p_asset_id, p_direction, p_price, sl, tp1, tp2, tp3,
      '1h', coalesce(p_rule, 'external_tech'), date_trunc('hour', now()) - interval '1 hour',
      atr_val, coalesce(p_rationale, 'External technical indicator alignment.'), coalesce(p_rule, 'external_tech')
    )
    on conflict (asset_id, timeframe, rule, candle_open_time) do nothing
    returning id into c_id;
  end if;

  return c_id;
end $$;

-- 4. Automated pg_cron invocation of run-pipeline Edge Function every 5 min --
create or replace function invoke_run_pipeline() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  svc_key text;
  hdrs jsonb := '{"Content-Type":"application/json"}'::jsonb;
begin
  select value into svc_key from app_secrets where key = 'service_role_key';
  if svc_key is not null then
    hdrs := hdrs || jsonb_build_object('Authorization', 'Bearer ' || svc_key);
  end if;
  perform net.http_post(
    url := 'https://etiqisoxcvfiokptdfyd.supabase.co/functions/v1/run-pipeline',
    headers := hdrs,
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
end $$;

revoke all on function asset_cache_ttl(asset_class), asset_needs_refresh(uuid),
  record_provider_call(text, int, text),
  upsert_external_quote_and_candidate(uuid, numeric, numeric, direction, text, text),
  invoke_run_pipeline() from public, anon, authenticated;

select cron.schedule('run-pipeline-edge', '*/5 * * * *', $$select invoke_run_pipeline()$$);
