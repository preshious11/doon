-- Observation evidence is nullable for existing rows. A receipt timestamp is not market evidence.
alter table public.candles
  add column validated_close_at timestamptz,
  add column response_arrived_at timestamptz,
  add constraint candle_validated_close check (
    validated_close_at is null or (is_final and validated_close_at > open_time and validated_close_at <= fetched_at)
  );

alter table public.latest_prices
  add column observed_at timestamptz,
  add column response_arrived_at timestamptz,
  add column observation_source text;

alter table public.ingest_requests add column response_arrived_at timestamptz;
alter table public.signal_marks add column observed_at timestamptz;
alter table public.signals add column market_data_pending_reason text;

create table public.candle_final_conflicts (
  asset_id uuid not null references public.assets(id) on delete cascade,
  timeframe public.timeframe not null,
  open_time timestamptz not null,
  provider text not null,
  primary key (asset_id, timeframe, open_time, provider)
);
alter table public.candle_final_conflicts enable row level security;
revoke all on public.candle_final_conflicts from public, anon, authenticated;

create index candles_validated_latest on public.candles (asset_id, timeframe, open_time desc)
where validated_close_at is not null;

-- Only apply the approved calendar. For intraday exchange bars, a regular session or an
-- existing early close supplies the upper bound. Twelve Data daily labels lack this evidence.
create function public.market_bar_close(p_class text, p_kind text, p_tf public.timeframe, p_open timestamptz)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select case
    when p_class = 'crypto' and date_bin(tf_interval(p_tf), p_open, timestamptz '2000-01-01 00:00:00Z') = p_open
      then p_open + case when p_tf = '1d' then interval '24 hours' else tf_interval(p_tf) end
    when p_class <> 'crypto' and p_tf = '1h' and market_open_at(p_class, p_kind, p_open)
      and p_open = date_bin(interval '1 hour', p_open,
        case when p_class = 'stock' or p_kind = 'proxy' then timestamptz '2000-01-01 00:30:00Z'
             else timestamptz '2000-01-01 00:00:00Z' end)
      then case when p_class = 'stock' or p_kind = 'proxy' then least(p_open + interval '1 hour',
        (((p_open at time zone 'America/New_York')::date
          + coalesce((select close_time from us_market_early_closes
                      where day = (p_open at time zone 'America/New_York')::date), time '16:00'))
          at time zone 'America/New_York'))
        else p_open + interval '1 hour' end
    when p_class <> 'crypto' and p_tf = '4h' and p_class <> 'stock' and p_kind = 'spot'
      and date_bin(interval '4 hours', p_open, timestamptz '2000-01-01 00:00:00Z') = p_open
      and not exists (select 1 from generate_series(0, 3) as h(slot)
                      where not market_open_at(p_class, p_kind, p_open + make_interval(hours => h.slot)))
      then p_open + interval '4 hours'
  end
$$;

-- Parse individual rows so a malformed provider row cannot abort the entire response.
-- For REST feeds without a completion flag, require a later aligned bar in the same
-- snapshot and a request made after the candidate bar's close.
create function public.accept_candle_response(p_asset uuid, p_provider text, p_tf public.timeframe,
  p_symbol text, p_sent timestamptz, p_arrived timestamptz, p_body jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a assets;
  payload jsonb;
  raw jsonb;
  normalized jsonb := '[]';
  rec record;
  parsed candles;
  t timestamptz;
  ends_at timestamptz;
  o numeric(28,10); h numeric(28,10); l numeric(28,10); c numeric(28,10); v numeric(28,4);
  stamp text;
  newest timestamptz;
  advanced integer := 0;
begin
  select * into a from assets where id = p_asset and is_active;
  if not found or p_symbol is null or p_symbol is distinct from a.quote_symbol
     or not coalesce(p_provider = a.quote_provider
         or (p_provider = 'bybit' and a.quote_provider = 'binance'), false)
     or p_sent is null or p_arrived is null or p_sent > p_arrived
     or p_sent > clock_timestamp() or p_arrived > clock_timestamp() then
    return 0;
  end if;

  case p_provider
    when 'binance' then payload := p_body;
    when 'gate' then payload := p_body;
    when 'bybit' then
      if p_body ->> 'retCode' is distinct from '0'
         or upper(p_body #>> '{result,symbol}') is distinct from upper(p_symbol)
         or p_body #>> '{result,category}' is distinct from 'spot' then return 0; end if;
      payload := p_body #> '{result,list}';
    when 'twelvedata' then
      if p_tf <> '1h' then return 0; end if;
      if not (p_body ? 'values') then p_body := p_body -> p_symbol; end if;
      if upper(p_body #>> '{meta,symbol}') is distinct from upper(p_symbol)
         or p_body #>> '{meta,interval}' is distinct from '1h' then return 0; end if;
      payload := p_body -> 'values';
    else return 0;
  end case;
  if jsonb_typeof(payload) is distinct from 'array' then return 0; end if;

  for raw in select value from jsonb_array_elements(payload) loop
    begin
      if p_provider = 'twelvedata' then
        stamp := raw ->> 'datetime';
        continue when stamp is null or stamp !~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$';
        t := (stamp || 'Z')::timestamptz;
        o := raw ->> 'open'; h := raw ->> 'high'; l := raw ->> 'low'; c := raw ->> 'close';
        v := nullif(raw ->> 'volume', '');
      else
        stamp := raw ->> 0;
        continue when stamp is null or stamp !~ '^\d{1,15}$';
        t := to_timestamp(stamp::numeric / case when p_provider = 'gate' then 1 else 1000 end);
        if p_provider = 'gate' then
          continue when coalesce(raw ->> 7, '') not in ('true', 'false');
          o := raw ->> 5; h := raw ->> 3; l := raw ->> 4; c := raw ->> 2; v := raw ->> 6;
        else
          o := raw ->> 1; h := raw ->> 2; l := raw ->> 3; c := raw ->> 4; v := raw ->> 5;
        end if;
      end if;
      ends_at := market_bar_close(a.asset_class::text, a.kind, p_tf, t);
      continue when ends_at is null or t > p_sent
        or num_nonnulls(o, h, l, c) <> 4 or greatest(o, h, l, c) = 'NaN'::numeric
        or least(o, h, l, c) <= 0 or h < greatest(o, c) or l > least(o, c)
        or (v is not null and (v < 0 or v = 'NaN'::numeric));
      if p_provider = 'binance' then
        continue when coalesce(raw ->> 6, '') !~ '^\d{1,15}$'
          or to_timestamp((raw ->> 6)::numeric / 1000) + interval '1 millisecond' <> ends_at;
      end if;
      normalized := normalized || jsonb_build_array(jsonb_build_object(
        't', t, 'closes', ends_at, 'o', o, 'h', h, 'l', l, 'c', c, 'v', v,
        'gate_complete', p_provider = 'gate' and raw ->> 7 = 'true'));
    exception when data_exception then
      continue;
    end;
  end loop;

  select max((value ->> 't')::timestamptz) into newest from jsonb_array_elements(normalized);
  -- Serialize canonical writes and certificate updates per asset, independently of publication.
  perform pg_advisory_xact_lock(hashtext('doon.market_observations'));
  insert into candle_final_conflicts (asset_id, timeframe, open_time, provider)
    select p_asset, p_tf, q.t, p_provider
    from jsonb_to_recordset(normalized) q(t timestamptz, closes timestamptz,
      o numeric, h numeric, l numeric, c numeric, v numeric, gate_complete boolean)
    where (p_provider = 'gate' and gate_complete and q.closes <= p_arrived)
       or (p_provider <> 'gate' and q.closes <= p_sent and newest >= q.closes)
    group by q.t
    having count(distinct row(q.o, q.h, q.l, q.c, q.v)) > 1
    on conflict do nothing;
  for rec in
    select q.t, q.closes, min(q.o) o, min(q.h) h, min(q.l) l, min(q.c) c, min(q.v) v
    from jsonb_to_recordset(normalized) q(t timestamptz, closes timestamptz,
      o numeric, h numeric, l numeric, c numeric, v numeric, gate_complete boolean)
    where (p_provider = 'gate' and gate_complete and q.closes <= p_arrived)
       or (p_provider <> 'gate' and q.closes <= p_sent and newest >= q.closes)
    group by q.t, q.closes
    having count(distinct row(q.o, q.h, q.l, q.c, q.v)) = 1
    order by q.t
  loop
    select * into parsed from candles where asset_id = p_asset and timeframe = p_tf and open_time = rec.t;
    if found and parsed.is_final and row(parsed.open, parsed.high, parsed.low, parsed.close, parsed.volume)
       is distinct from row(rec.o, rec.h, rec.l, rec.c, rec.v) then
      insert into candle_final_conflicts values (p_asset, p_tf, rec.t, p_provider) on conflict do nothing;
      continue;
    end if;

    insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume,
      source, is_final, fetched_at, validated_close_at, response_arrived_at)
    values (p_asset, p_tf, rec.t, rec.o, rec.h, rec.l, rec.c, rec.v,
      p_provider, true, clock_timestamp(), rec.closes, p_arrived)
    on conflict (asset_id, timeframe, open_time) do update
      set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
          volume = excluded.volume, source = excluded.source, is_final = true, fetched_at = excluded.fetched_at,
          validated_close_at = excluded.validated_close_at, response_arrived_at = excluded.response_arrived_at
      where not candles.is_final;
    if found then
      advanced := advanced + 1;
    elsif parsed.validated_close_at is null then
      -- Exact independent provider evidence can certify a legacy row without changing its price or write time.
      -- Preserve the original receipt semantics and use the actual evidence arrival for the certification.
      update candles set validated_close_at = rec.closes, response_arrived_at = p_arrived
        where asset_id = p_asset and timeframe = p_tf and open_time = rec.t and fetched_at >= rec.closes;
      if found then advanced := advanced + 1; end if;
    end if;
  end loop;
  return advanced;
end $$;

revoke all on function public.market_bar_close(text, text, public.timeframe, timestamptz),
  public.accept_candle_response(uuid, text, public.timeframe, text, timestamptz, timestamptz, jsonb)
from public, anon, authenticated;


-- Match required pipeline stages by fencing the run before taking the observation lock.
create function public.fence_pipeline_observation() returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare run_id text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-doon-run';
begin
  if run_id is not null then
    perform 1 from public.pipeline_runs where id = run_id::uuid
      and outcome = 'running' and lease_until > clock_timestamp() for share;
    if not found then raise exception 'pipeline lease unavailable'; end if;
  end if;
end $$;
revoke all on function public.fence_pipeline_observation() from public, anon, authenticated, service_role;

-- A live quote uses provider event time. A candle price uses the validated close of its interval.
-- The shared conflict clause serializes concurrent writers and never regresses event time.
create function public.write_market_quote(p_asset uuid, p_price numeric, p_change numeric,
  p_observed timestamptz, p_arrived timestamptz, p_source text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_price is null or not (p_price > 0 and p_price < 'Infinity'::numeric)
     or p_observed is null or p_arrived is null or p_observed > p_arrived or p_arrived > clock_timestamp()
     or p_source is null then return false; end if;
  perform fence_pipeline_observation();
  perform pg_advisory_xact_lock(hashtext('doon.market_observations'));
  insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, checked_at, is_sample,
    observed_at, response_arrived_at, observation_source)
  values (p_asset, p_price, p_change, clock_timestamp(), clock_timestamp(), false,
    p_observed, p_arrived, p_source)
  on conflict (asset_id) do update set
    price = excluded.price, change_24h_pct = excluded.change_24h_pct,
    fetched_at = excluded.fetched_at, checked_at = excluded.checked_at, is_sample = false,
    observed_at = excluded.observed_at, response_arrived_at = excluded.response_arrived_at,
    observation_source = excluded.observation_source
  where latest_prices.observed_at is null or latest_prices.observed_at < excluded.observed_at;
  return found;
end $$;

-- Keep the existing RPC signature for old Edge revisions. Its undated observations are untrusted.
create or replace function public.upsert_external_quote_and_candidate(p_asset_id uuid, p_price numeric,
  p_change_pct numeric default null, p_direction public.direction default null,
  p_rule text default null, p_rationale text default null)
returns uuid language sql security definer set search_path = public, pg_temp as $$ select null::uuid $$;

-- The Finnhub quote endpoint is documented for US-listed instruments. Commodity
-- reference prices and the Finnhub FX symbol path cannot use this writer.
create function public.store_finnhub_stock_quote(p_asset uuid, p_symbol text, p_price numeric,
  p_change numeric, p_timestamp bigint, p_arrived timestamptz)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_timestamp is null or p_timestamp not between 1 and 9999999999
     or not exists (select 1 from assets where id = p_asset and is_active
          and quote_provider = 'twelvedata' and quote_symbol = p_symbol and symbol = p_symbol
          and (asset_class = 'stock' or kind = 'proxy')) then return false; end if;
  return write_market_quote(p_asset, p_price, p_change, to_timestamp(p_timestamp), p_arrived, 'finnhub');
end $$;

create or replace function public.refresh_asset_quote(p_asset_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare latest candles; previous_close numeric;
begin
  select * into latest from candles where asset_id = p_asset_id and timeframe in ('15m', '1h', '1d')
    and validated_close_at <= clock_timestamp()
  order by validated_close_at desc, tf_interval(timeframe) limit 1;
  if not found then return; end if;
  select close into previous_close from candles where asset_id = p_asset_id
    and timeframe = latest.timeframe and validated_close_at <= latest.validated_close_at - interval '24 hours'
  order by validated_close_at desc limit 1;
  perform write_market_quote(p_asset_id, latest.close,
    case when previous_close > 0 then round((latest.close / previous_close - 1) * 100, 4) end,
    latest.validated_close_at, latest.response_arrived_at, 'candle');
end $$;

create or replace function public.build_derived_4h(p_asset uuid) returns integer
language sql security definer set search_path = public, pg_temp as $$
  with hours as (
    select c.*, date_bin(interval '4 hours', open_time, timestamptz '2000-01-01 00:00:00Z') bucket
    from candles c where asset_id = p_asset and timeframe = '1h'
      and validated_close_at = open_time + interval '1 hour'
      and open_time > now() - interval '200 days'
  ), agg as (
    select bucket, (array_agg(open order by open_time))[1] o, max(high) h, min(low) l,
      (array_agg(close order by open_time desc))[1] c, sum(volume) v, max(response_arrived_at) arrived
    from hours
    where open_time = date_bin(interval '1 hour', open_time, bucket)
    group by bucket
    having count(*) = 4 and min(open_time) = bucket and max(open_time) = bucket + interval '3 hours'
  ), ins as (
    insert into candles (asset_id, timeframe, open_time, open, high, low, close, volume, source,
      is_final, validated_close_at, response_arrived_at)
    select p_asset, '4h', bucket, o, h, l, c, v, 'derived', true, bucket + interval '4 hours', arrived
    from agg
    where bucket + interval '4 hours' <= now()
    on conflict (asset_id, timeframe, open_time) do update
      set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
          volume = excluded.volume, source = excluded.source, is_final = true,
          fetched_at = excluded.fetched_at, validated_close_at = excluded.validated_close_at,
          response_arrived_at = excluded.response_arrived_at
      where not candles.is_final
         or (candles.validated_close_at is null and candles.fetched_at >= excluded.validated_close_at
             and row(candles.open, candles.high, candles.low, candles.close, candles.volume)
                 is not distinct from row(excluded.open, excluded.high, excluded.low, excluded.close, excluded.volume))
    returning 1
  )
  select count(*)::integer from ins
$$;

-- Drain answered legacy requests without treating their unverified prices as observations.
create or replace function public.refresh_quotes() returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  with answered as materialized (
    select q.request_id from public.quote_requests q
    where exists (select from net._http_response r where r.id = q.request_id)
    order by q.sent_at, q.request_id limit 500 for update of q skip locked
  )
  delete from public.quote_requests q using answered a where q.request_id = a.request_id;

  with expired as materialized (
    select id from public.provider_calls where called_at < statement_timestamp() - interval '3 days'
    order by called_at, id limit 500 for update skip locked
  )
  delete from public.provider_calls p using expired e where p.id = e.id;
end $$;

revoke all on function public.write_market_quote(uuid, numeric, numeric, timestamptz, timestamptz, text),
  public.store_finnhub_stock_quote(uuid, text, numeric, numeric, bigint, timestamptz)
from public, anon, authenticated;
grant execute on function public.store_finnhub_stock_quote(uuid, text, numeric, numeric, bigint, timestamptz) to service_role;
grant execute on function public.asset_needs_refresh(uuid), public.record_provider_call(text, integer, text) to service_role;

-- Keep the installed quota, request scheduling, target batching and Vault handling.
-- Refuse to apply if the expected active response-consumption block is missing.
do $migration$
declare definition text; start_at integer; end_at integer;
begin
  definition := replace(pg_get_functiondef('public.ingest_candles()'::regprocedure), chr(13), '');
  start_at := strpos(definition, '        rows := case pending.provider');
  end_at := strpos(definition, E'      end loop;\n    end if;\n    update ingest_requests');
  if start_at = 0 or end_at <= start_at
     or strpos(definition, 'r.targets, h.content, h.status_code') = 0
     or strpos(definition, 'for update of r skip locked') = 0
     or strpos(definition, 'perform doon_retention.prune_ingest(false)') = 0 then
    raise exception 'Unrecognized candle ingestion definition';
  end if;
  definition := overlay(definition placing $body$        if accept_candle_response((target ->> 'asset_id')::uuid, pending.provider, pending.timeframe,
          target ->> 'symbol', pending.sent_at, pending.arrived_at, body) > 0 then
          if pending.timeframe = '1h' then
            perform build_derived_4h((target ->> 'asset_id')::uuid)
            where exists (select 1 from assets x where x.id = (target ->> 'asset_id')::uuid
              and x.asset_class not in ('crypto', 'stock') and x.kind = 'spot');
          end if;
          perform refresh_asset_quote((target ->> 'asset_id')::uuid);
        end if;
$body$ from start_at for end_at - start_at);
  definition := replace(definition, 'r.targets, h.content, h.status_code',
    'r.targets, r.sent_at, h.created as arrived_at, h.content, h.status_code');
  definition := replace(definition, 'update ingest_requests set done = true where request_id = pending.request_id;',
    'update ingest_requests set done = true, response_arrived_at = pending.arrived_at where request_id = pending.request_id;');
  -- Avoid processing the same outstanding HTTP reply in overlapping cron and Edge transactions.
  definition := replace(definition, '-- 1. Store what earlier requests brought back.',
    E'perform public.fence_pipeline_observation();\n  if not pg_try_advisory_xact_lock(hashtext(''doon.market_observations'')) then return; end if;\n  -- 1. Store what earlier requests brought back.');
  -- Use only validated rows as watermarks so unverifiable old rows cannot prevent a bounded re-fetch.
  definition := replace(definition, 'and is_final', 'and validated_close_at is not null');
  definition := replace(definition, 'and c.is_final', 'and c.validated_close_at is not null');
  -- Daily requests remain implemented for crypto. Twelve Data daily labels have no approved close.
  definition := replace(definition, 'array[''1h'', ''1d'']::timeframe[]', 'array[''1h'']::timeframe[]');
  execute definition;
end $migration$;


-- Find the next approved slot on the established UTC or US session grid.
-- No daily session-close policy is inferred for non-crypto markets.
create function public.next_observed_bar(p_class text, p_kind text, p_tf public.timeframe, p_at timestamptz)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select case
    when p_class = 'crypto' and date_bin(tf_interval(p_tf), p_at, timestamptz '2000-01-01 00:00:00Z') = p_at
      then p_at
    when p_class <> 'crypto' and p_tf in ('1h', '4h') then
      (select candidate from generate_series(
        date_bin(tf_interval(p_tf), p_at,
          case when p_class = 'stock' or p_kind = 'proxy' then timestamptz '2000-01-01 00:30:00Z'
            else timestamptz '2000-01-01 00:00:00Z' end),
        p_at + interval '10 days', tf_interval(p_tf)) candidate
       where candidate >= p_at and market_bar_close(p_class, p_kind, p_tf, candidate) is not null
       limit 1)
  end
$$;

create function public.asset_data_unavailable(p_asset uuid, p_at timestamptz default now())
returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare a assets; latest_open timestamptz; reopened_at timestamptz;
begin
  select * into a from assets where id = p_asset;
  select max(open_time) into latest_open from candles where asset_id = p_asset and timeframe = '1h' and validated_close_at <= p_at;
  if latest_open is null then return true; end if;
  if not market_open_at(a.asset_class::text, a.kind, p_at) then return a.is_stale; end if;
  if a.asset_class = 'crypto' or market_open_at(a.asset_class::text, a.kind, p_at - interval '3 hours') then
    return latest_open < p_at - interval '3 hours';
  end if;
  select max(t) into reopened_at from generate_series(
    date_bin(interval '5 minutes', p_at - interval '3 hours', timestamptz '2000-01-01 00:00:00Z'),
    p_at, interval '5 minutes') t
    where market_open_at(a.asset_class::text, a.kind, t)
      and not market_open_at(a.asset_class::text, a.kind, t - interval '1 minute');
  return reopened_at is null or latest_open < reopened_at;
end $$;

create or replace function public.refresh_staleness() returns void
language sql security definer set search_path = public, pg_temp as $$
  with state as materialized (
    select id, asset_data_unavailable(id) stale from assets where is_active
      and quote_provider in ('binance', 'twelvedata', 'gate')
  )
  update assets a set is_stale = s.stale,
    stale_reason = case when s.stale then 'No validated hourly candle in the current freshness window' end
  from state s where s.id = a.id and a.is_stale is distinct from s.stale
$$;

create or replace function public.next_candle_slot(p_asset uuid, p_tf public.timeframe) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select next_observed_bar(a.asset_class::text, a.kind, p_tf,
    (select max(validated_close_at) from candles where asset_id = a.id and timeframe = p_tf))
  from assets a where a.id = p_asset
$$;

create or replace function public.candle_is_due(p_asset uuid, p_tf public.timeframe) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare a assets; slot timestamptz;
begin
  select * into a from assets where id = p_asset;
  slot := next_candle_slot(p_asset, p_tf);
  return slot is null or now() >= market_bar_close(a.asset_class::text, a.kind, p_tf, slot)
    + make_interval(secs => 3 + random() * 20);
end $$;

-- Scheduled and on-demand publication use the same locked writer. Recheck market data
-- after acquiring a per-asset row lock shared with ingest and reference quote writes.
do $migration$
declare definition text; fn regprocedure;
begin
  foreach fn in array array['public.collect_candidates()'::regprocedure,
    'public.vet_candidate(uuid)'::regprocedure, 'public.approve_candidate(uuid,text)'::regprocedure,
    'public.publish_gate(uuid)'::regprocedure, 'public.detect_move_alerts(timestamptz)'::regprocedure,
    'public.circuit_check()'::regprocedure, 'public.circuit_reason()'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    if fn = 'public.circuit_reason()'::regprocedure and
       (strpos(definition, 'pipeline_failure_streak') = 0 or strpos(definition, 'cron.job_run_details') = 0
        or strpos(definition, 'and c.is_final') = 0 or strpos(definition, 'and p.is_final') = 0) then
      raise exception 'Unrecognized pipeline breaker definition';
    end if;
    definition := replace(definition, 'and is_final', 'and validated_close_at <= now()');
    definition := replace(definition, 'AND is_final', 'AND validated_close_at <= now()');
    definition := replace(definition, 'and c.is_final', 'and c.validated_close_at <= now()');
    definition := replace(definition, 'and p.is_final', 'and p.validated_close_at <= now()');
    if fn = 'public.collect_candidates()'::regprocedure then
      if strpos(definition, 'not is_stale and quote_provider') = 0 then raise exception 'Unrecognized rule collector'; end if;
      definition := replace(definition, 'not is_stale and quote_provider', 'not is_stale and not asset_data_unavailable(id) and quote_provider');
      definition := replace(definition, 'select id, price_decimals, asset_class from assets',
        'select id, price_decimals, asset_class, kind from assets');
      definition := replace(definition, 'h numeric[];', 'idx integer; starts_at integer; h numeric[];');
      definition := replace(definition, '      dp := a.price_decimals + 2;', $rules$
      -- Run on the contiguous suffix of reviewed candle slots. Scheduled closures are skipped.
      starts_at := 1;
      for idx in 2 .. cardinality(opens) loop
        if opens[idx] is distinct from next_observed_bar(a.asset_class::text, a.kind, tf,
            market_bar_close(a.asset_class::text, a.kind, tf, opens[idx - 1])) then
          starts_at := idx;
        end if;
      end loop;
      opens := opens[starts_at:]; h := h[starts_at:]; l := l[starts_at:]; c := c[starts_at:]; v := v[starts_at:];
      dp := a.price_decimals + 2;$rules$);
    elsif fn = 'public.publish_gate(uuid)'::regprocedure then
      if strpos(definition, 'closes_at := c.candle_open_time + tf_interval(c.timeframe);') = 0
         or strpos(definition, 'lp.fetched_at') = 0 then raise exception 'Unrecognized publish gate'; end if;
      definition := replace(definition, 'closes_at := c.candle_open_time + tf_interval(c.timeframe);', $gate$
        select validated_close_at into closes_at from candles
        where asset_id = c.asset_id and timeframe = c.timeframe and open_time = c.candle_open_time;
        if closes_at is null or closes_at > clock_timestamp() then return 'the signal candle has no validated close'; end if;$gate$);
      definition := replace(definition, 'if a.is_stale then', 'if a.is_stale or asset_data_unavailable(a.id) then');
      definition := replace(definition, 'lp.fetched_at', 'lp.observed_at');
      definition := replace(definition, 'live is not null and live_at >= now()', 'live is not null and live_at <= clock_timestamp() and live_at >= clock_timestamp()');
      definition := replace(definition, 'FUNCTION public.publish_gate(p_id uuid)',
        'FUNCTION public.publish_gate_at(p_id uuid, p_at timestamptz)');
      definition := replace(definition, 'asset_data_unavailable(a.id)', 'asset_data_unavailable(a.id, p_at)');
      definition := replace(definition, 'clock_timestamp()', 'p_at');
      definition := replace(definition, 'now()', 'p_at');
    elsif fn = 'public.vet_candidate(uuid)'::regprocedure then
      definition := replace(definition, E'IF a.is_stale THEN RETURN ''asset data is stale: '' || coalesce(a.stale_reason, ''unknown''); END IF;\n  IF NOT market_open_at(a.asset_class::text, a.kind, now()) THEN RETURN ''market is closed''; END IF;', E'IF NOT market_open_at(a.asset_class::text, a.kind, now()) THEN RETURN ''market is closed''; END IF;\n  IF a.is_stale OR asset_data_unavailable(a.id) THEN RETURN ''asset data is stale: '' || coalesce(a.stale_reason, ''unavailable''); END IF;');
    end if;
    execute definition;
  end loop;

  execute $gate_wrapper$
    create or replace function public.publish_gate(p_id uuid) returns text
    language sql security definer set search_path = public, pg_temp as $gate$
      select publish_gate_at(p_id, clock_timestamp())
    $gate$
  $gate_wrapper$;
  revoke all on function public.publish_gate_at(uuid, timestamptz) from public, anon, authenticated, service_role;

  definition := pg_get_functiondef('public.publish_approved()'::regprocedure);
  if strpos(definition, 'why := publish_gate(c.id);') = 0 then raise exception 'Unrecognized publication writer'; end if;
  definition := replace(definition, 'select * into a from assets where id = c.asset_id;',
    'perform pg_advisory_xact_lock(hashtext(''doon.market_observations'')); select * into a from assets where id = c.asset_id;');
  execute definition;

  foreach fn in array array['public.check_live_entries()'::regprocedure,
    'public.queue_signal_event_notifications()'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    if strpos(definition, 'lp.fetched_at') = 0 then raise exception 'Unrecognized live quote consumer'; end if;
    definition := replace(definition, 'lp.fetched_at >= now()', 'lp.observed_at <= now() and lp.observed_at >= now()');
    if fn = 'public.check_live_entries()'::regprocedure then
      definition := replace(definition, 'and lp.observed_at <= now()',
        'and lp.observed_at > sg.published_at and lp.observed_at <= now()
          and (sg.expires_at is null or sg.expires_at > now()) and lp.observation_source <> ''candle''');
      definition := replace(definition, 'sg.direction, lp.price', 'sg.direction, lp.price, lp.observed_at');
      definition := replace(definition, 'entry_reached_at = now()', 'entry_reached_at = s.observed_at');
      definition := replace(definition, 's.entry_price, now(), ''live price''', 's.entry_price, s.observed_at, ''live price''');
    else
      -- A closed-candle price is historical evidence. Avoid offering it as a current trade in push copy.
      definition := replace(definition, 'and lp.observed_at <= now()',
        'and lp.observation_source <> ''candle'' and lp.observed_at <= now()');
    end if;
    execute definition;
  end loop;
end $migration$;

create function public.market_data_state()
returns table (asset_id uuid, market_open boolean, data_unavailable boolean)
language sql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
  select a.id, market_open_at(a.asset_class::text, a.kind, now()), a.is_stale or asset_data_unavailable(a.id)
  from public.assets a where a.is_active and (select public.terms_eligible())
$$;
revoke all on function public.next_observed_bar(text,text,public.timeframe,timestamptz),
  public.asset_data_unavailable(uuid,timestamptz), public.market_data_state() from public, anon, authenticated;
grant execute on function public.market_data_state() to authenticated;


create function public.first_signal_session_close(p_class text, p_kind text, p_published timestamptz)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select t from generate_series(
    date_bin(interval '30 minutes', p_published, timestamptz '2000-01-01 00:00:00Z'),
    least(now(), p_published + interval '8 days'), interval '30 minutes') t
  where p_class <> 'crypto' and t > p_published and not market_open_at(p_class, p_kind, t)
    and market_open_at(p_class, p_kind, t - interval '1 minute')
  limit 1
$$;

-- Record coverage earned by this worker separately from legacy cursors, which
-- could have skipped missing bars. Only the sanitized status is on the app row.
create table public.signal_outcome_evidence (
  signal_id uuid primary key references public.signals(id) on delete cascade,
  published_at timestamptz not null,
  verified_through timestamptz,
  required_from timestamptz,
  required_until timestamptz,
  cutoff timestamptz,
  reason text
);
alter table public.signal_outcome_evidence enable row level security;
revoke all on public.signal_outcome_evidence from public, anon, authenticated, service_role;
create index signal_outcome_evidence_pending on public.signal_outcome_evidence (published_at, signal_id)
where reason is not null;

create view public.operator_outcome_status as
select
  (select count(*) from public.signal_outcome_evidence where reason is not null) as unresolved_signals,
  (select row_to_json(oldest) from (
    select e.signal_id, e.published_at, a.symbol, s.timeframe,
      e.required_from, e.required_until, e.cutoff, e.reason
    from public.signal_outcome_evidence e
    join public.signals s on s.id = e.signal_id
    join public.assets a on a.id = s.asset_id
    where e.reason is not null
    order by e.published_at, e.signal_id limit 1
  ) oldest) as oldest_unresolved_signal;
revoke all on public.operator_outcome_status from public, anon, authenticated, service_role;
create view doon_reporting.operator_outcome_status as select * from public.operator_outcome_status;
revoke all on doon_reporting.operator_outcome_status from public, anon, authenticated, service_role;
do $$ begin
  if exists (select from pg_roles where rolname = 'doon_monitor') then
    grant select on doon_reporting.operator_outcome_status to doon_monitor;
  end if;
end $$;

create function public.clear_signal_outcome_evidence() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from signal_outcome_evidence where signal_id = new.id;
  return null;
end $$;
revoke all on function public.clear_signal_outcome_evidence() from public, anon, authenticated, service_role;
create trigger clear_signal_outcome_evidence after update of status on public.signals
for each row when (old.status in ('active', 'tp1_hit', 'tp2_hit')
  and new.status not in ('active', 'tp1_hit', 'tp2_hit'))
execute function public.clear_signal_outcome_evidence();

-- Retain the existing event and stop/target precedence. Advance only over the expected
-- verified bar, and only up to the first applicable close/expiry boundary.
do $migration$
declare definition text; start_at integer;
begin
  definition := pg_get_functiondef('public.track_outcomes()'::regprocedure);
  if strpos(definition, 'closes := least(cd.open_time + tf_interval(s.timeframe), now());') = 0
     or strpos(definition, 'if not closed then') = 0 then raise exception 'Unrecognized outcome tracker'; end if;
  definition := replace(definition, 'last_close numeric;', $decl$
    a assets; expected timestamptz; cursor_close timestamptz; cutoff timestamptz; session_close timestamptz;
    pending_reason text; verified_through timestamptz; missing_from timestamptz; missing_until timestamptz;
    evaluated_close numeric;$decl$);
  -- Lock the signal before writing diagnostics, in the same order as manual close
  -- and its cleanup trigger. Recheck the open status after waiting for that lock.
  if strpos(definition, 'order by published_at loop') = 0 then raise exception 'Unrecognized outcome signal query'; end if;
  definition := replace(definition, 'order by published_at loop', 'order by published_at, id for update loop');
  definition := replace(definition, '    closed := false;', $body$
    closed := false;
    pending_reason := null;
    select * into a from assets where id = s.asset_id;
    session_close := first_signal_session_close(a.asset_class::text, a.kind, s.published_at);
    cutoff := least(coalesce(session_close, 'infinity'), coalesce(s.expires_at, 'infinity'));
    cursor_close := null;
    missing_from := null;
    missing_until := null;
    evaluated_close := null;
    select e.verified_through into verified_through from signal_outcome_evidence e where e.signal_id = s.id;
    if s.last_checked_candle is not null then
      select b.validated_close_at, b.close into cursor_close, evaluated_close from candles b
        where b.asset_id = s.asset_id and b.timeframe = s.timeframe and b.open_time = s.last_checked_candle
          and b.validated_close_at = verified_through;
      if cursor_close is null then
        missing_from := s.last_checked_candle;
        missing_until := market_bar_close(a.asset_class::text, a.kind, s.timeframe, missing_from);
      end if;
    elsif s.candidate_id is not null then
      select b.validated_close_at, k.candle_open_time into cursor_close, missing_from from signal_candidates k
        left join candles b on b.asset_id = s.asset_id and b.timeframe = s.timeframe and b.open_time = k.candle_open_time
      where k.id = s.candidate_id;
      if cursor_close is null then
        missing_until := market_bar_close(a.asset_class::text, a.kind, s.timeframe, missing_from);
      end if;
    else
      -- A signal without a candidate must have evidence beginning at publication.
      expected := next_observed_bar(a.asset_class::text, a.kind, s.timeframe, s.published_at);
      if expected = s.published_at then
        cursor_close := expected;
      else
        missing_from := s.published_at;
        missing_until := expected;
      end if;
    end if;
    expected := next_observed_bar(a.asset_class::text, a.kind, s.timeframe, cursor_close);
    if expected is null then
      pending_reason := 'Outcome start or cursor has no validated time';
    end if;$body$);
  start_at := strpos(definition, '      select open_time, high, low, close from candles');
  if start_at = 0 then raise exception 'Unrecognized outcome candle query'; end if;
  definition := overlay(definition placing $body$      select open_time, high, low, close, validated_close_at from candles
      where asset_id = s.asset_id and timeframe = s.timeframe and validated_close_at <= least(now(), cutoff)
        and open_time >= expected
      order by open_time
    loop
      exit when cd.open_time <> expected;
      closes := cd.validated_close_at;
      verified_through := closes;
      evaluated_close := cd.close;
      expected := next_observed_bar(a.asset_class::text, a.kind, s.timeframe, closes);
$body$ from start_at for strpos(definition, '      out := candle_outcome') - start_at);
  start_at := strpos(definition, '    if not closed then');
  definition := left(definition, start_at - 1) || $body$    if not closed and pending_reason is null then
      if expected is null then
        pending_reason := 'Expected candle slot cannot be established';
      elsif market_bar_close(a.asset_class::text, a.kind, s.timeframe, expected) <= least(now(), cutoff) then
        pending_reason := 'Waiting for the next expected completed candle';
        missing_from := expected;
        missing_until := market_bar_close(a.asset_class::text, a.kind, s.timeframe, expected);
      elsif cutoff <= now() then
        -- A missing or straddling bar leaves the elapsed part of the interval
        -- unverified. Require an evaluated bar to end at the original cutoff.
        if verified_through is distinct from cutoff then
          pending_reason := 'Outcome evidence does not cover settlement cutoff';
          missing_from := coalesce(verified_through, cursor_close);
          missing_until := cutoff;
        elsif s.entry_reached_at is null then
          perform close_signal(s.id, 'cancelled', 'cancelled', null, cutoff, 'not entered before the signal ended.');
          events := events + 1;
          closed := true;
        elsif evaluated_close is null or verified_through < s.entry_reached_at then
          pending_reason := 'No validated closing price at or after entry';
          missing_from := cutoff;
          missing_until := cutoff;
        else
          perform close_signal(s.id, 'expired', 'expired', evaluated_close, cutoff,
            case when session_close = cutoff then 'Closed when its market closed.'
                 else 'Expired without reaching the stop or the last target.' end);
          events := events + 1;
          closed := true;
        end if;
      end if;
    end if;
    if not closed and (verified_through is not null or pending_reason is not null) then
      insert into signal_outcome_evidence (signal_id, published_at, verified_through, required_from, required_until, cutoff, reason)
      values (s.id, s.published_at, verified_through, missing_from, missing_until, nullif(cutoff, 'infinity'), pending_reason)
      on conflict (signal_id) do update set verified_through = excluded.verified_through,
        required_from = excluded.required_from, required_until = excluded.required_until,
        cutoff = excluded.cutoff, reason = excluded.reason
      where (signal_outcome_evidence.verified_through, signal_outcome_evidence.required_from,
             signal_outcome_evidence.required_until, signal_outcome_evidence.cutoff, signal_outcome_evidence.reason)
        is distinct from (excluded.verified_through, excluded.required_from, excluded.required_until, excluded.cutoff, excluded.reason);
    end if;
    if closed then pending_reason := null; end if;
    update signals set market_data_pending_reason = pending_reason where id = s.id
      and market_data_pending_reason is distinct from pending_reason;
  end loop;
  return events;
end
$function$;
$body$;
  execute definition;
end $migration$;

-- The dedicated session-close job remains scheduled. Use the same worker and lock so
-- a price-based close cannot race ahead of the last eligible entry/stop/target candle.
create or replace function public.close_signals_at_market_close() returns integer
language sql security definer set search_path = public, pg_temp as $$ select track_outcomes() $$;

create or replace function public.refresh_signal_marks() returns integer
language sql security definer set search_path = public, pg_temp as $$
  with latest as (
    select s.id, c.close, c.open_time, c.validated_close_at
    from signals s cross join lateral (
      select close, open_time, validated_close_at from candles
      where asset_id = s.asset_id and timeframe in ('1h', s.timeframe)
        and validated_close_at <= now()
      order by (timeframe = '1h') desc, validated_close_at desc limit 1
    ) c where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
  ), changed as (
    insert into signal_marks (signal_id, price, candle_open_time, observed_at)
    select id, close, open_time, validated_close_at from latest
    on conflict (signal_id) do update set price = excluded.price, candle_open_time = excluded.candle_open_time,
      observed_at = excluded.observed_at, updated_at = now()
    where signal_marks.observed_at is null or signal_marks.observed_at < excluded.observed_at
    returning 1
  )
  select count(*)::integer from changed
$$;

revoke all on function public.first_signal_session_close(text,text,timestamptz) from public, anon, authenticated;
