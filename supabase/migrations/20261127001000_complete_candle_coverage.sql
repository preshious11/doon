-- Binance spot does not expose these three symbols. Gate exposes the native
-- SATS unit, avoiding confusion with Binance's bundled 1000SATS instrument.
alter table public.assets drop constraint if exists assets_quote_provider_check;
alter table public.assets add constraint assets_quote_provider_check
  check (quote_provider in ('binance', 'twelvedata', 'gate'));

insert into public.provider_limits (provider, per_minute, per_day, reserve_pct, ttl_minutes)
values ('gate', 30, 5000, 0, 5) on conflict (provider) do nothing;

update public.assets set quote_provider = 'gate',
  quote_symbol = replace(symbol, '/', '_'),
  price_decimals = case when symbol = 'SATS/USDT' then 10 else price_decimals end
where symbol in ('KAS/USDT', 'PRIME/USDT', 'SATS/USDT');

create or replace function public.parse_gate(body jsonb) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    't', to_char(to_timestamp((k ->> 0)::bigint) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'o', k ->> 5, 'h', k ->> 3, 'l', k ->> 4, 'c', k ->> 2,
    'v', case when jsonb_array_length(k) >= 8 then k ->> 6 else null end
  ) order by (k ->> 0)::bigint), '[]'::jsonb)
  from jsonb_array_elements(body) k
$$;
revoke all on function public.parse_gate(jsonb) from public, anon, authenticated;

do $migration$
declare definition text; function_name text;
begin
  select pg_get_functiondef('public.ingest_candles()'::regprocedure) into definition;
  if position('parse_gate(body)' in definition) = 0 then
    if position('for a in select id, quote_symbol, asset_class from assets where is_active and quote_provider = ''binance'' order by symbol loop' in definition) = 0 then
      raise exception 'Unrecognized crypto ingestion loop; no changes applied';
    end if;
    definition := replace(definition,
      'for a in select id, quote_symbol, asset_class from assets where is_active and quote_provider = ''binance'' order by symbol loop',
      'for a in select id, quote_symbol, asset_class, quote_provider from assets where is_active and quote_provider in (''binance'', ''gate'') order by (select max(c.open_time) from candles c where c.asset_id = assets.id and c.timeframe = ''1h'' and c.is_final) nulls first, symbol loop');
    definition := replace(definition,
      'when ''bybit'' then case when body ->> ''retCode'' = ''0'' then parse_bybit(body) else ''[]''::jsonb end',
      'when ''bybit'' then case when body ->> ''retCode'' = ''0'' then parse_bybit(body) else ''[]''::jsonb end
          when ''gate'' then case when jsonb_typeof(body) = ''array'' then parse_gate(body) else ''[]''::jsonb end');
    definition := replace(definition,
      'if (select paused_until is null or paused_until <= now() from provider_limits where provider = ''binance'') and reserve_credits(''binance'', 2, 1) > 0 then',
      'if a.quote_provider = ''gate'' and (select paused_until is null or paused_until <= now() from provider_limits where provider = ''gate'') and reserve_credits(''gate'', 1, 1) > 0 then
        chosen := ''gate'';
        select net.http_get(url := ''https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair='' || upper(a.quote_symbol) ||
          ''&interval='' || tf::text || ''&limit=300'', timeout_milliseconds := 15000) into request;
      elsif a.quote_provider = ''binance'' and (select paused_until is null or paused_until <= now() from provider_limits where provider = ''binance'') and reserve_credits(''binance'', 2, 1) > 0 then');
    definition := replace(definition,
      'elsif (select paused_until is null or paused_until <= now() from provider_limits where provider = ''bybit'')',
      'elsif a.quote_provider = ''binance'' and (select paused_until is null or paused_until <= now() from provider_limits where provider = ''bybit'')');
    execute definition;
  end if;

  -- Recent failed Binance attempts must not postpone a provider correction.
  if position('a.quote_provider <> ''gate''' in definition) = 0 then
    definition := replace(definition, 'r.timeframe = tf and r.targets',
      'r.timeframe = tf and (a.quote_provider <> ''gate'' or r.provider = ''gate'') and r.targets');
    execute definition;
  end if;

  foreach function_name in array array['collect_candidates', 'refresh_staleness'] loop
    select pg_get_functiondef(to_regprocedure('public.' || function_name || '()')) into definition;
    definition := replace(definition, 'quote_provider in (''binance'', ''twelvedata'')',
      'quote_provider in (''binance'', ''twelvedata'', ''gate'')');
    execute definition;
  end loop;
end $migration$;
