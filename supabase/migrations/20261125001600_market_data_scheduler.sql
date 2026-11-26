-- Market data scheduler, following "Doon market data provider plan".
-- One backend job spends each provider's quota. Assets are fetched by tier and only while their market is open,
-- every call is written to a ledger first, and a provider that answers with 429, 403 or 401 is paused.

-- Provider limits are data, so a plan change is an update and not a deploy. Read on 25 November 2026.
create table provider_limits (
  provider text primary key,
  per_minute int not null,
  per_day int not null,
  reserve_pct int not null default 20,
  paused_until timestamptz,
  paused_reason text
);
insert into provider_limits (provider, per_minute, per_day) values ('twelvedata', 8, 800);

create table provider_calls (
  id bigint generated always as identity primary key,
  provider text not null references provider_limits(provider),
  credits int not null,
  called_at timestamptz not null default now()
);
create index provider_calls_when on provider_calls (provider, called_at);

create table provider_alerts (
  provider text not null,
  day date not null,
  level int not null,
  raised_at timestamptz not null default now(),
  primary key (provider, day, level)
);

alter table provider_limits enable row level security;
alter table provider_calls enable row level security;
alter table provider_alerts enable row level security;
revoke all on provider_limits, provider_calls, provider_alerts from anon, authenticated;

-- How often an asset is refreshed, by tier (minutes). Tier 1: an open signal or on someone's watchlist.
-- Tier 2: has had a signal. Tier 3: everything else.
create table tier_intervals (tier int primary key, minutes int not null);
insert into tier_intervals values (1, 15), (2, 60), (3, 240);
alter table tier_intervals enable row level security;
revoke all on tier_intervals from anon, authenticated;

-- Is this asset's market open right now? Weekday hours only; exchange holidays are not modelled yet.
create function market_is_open(asset_class text, at timestamptz default now()) returns boolean
language sql stable as $$
  select case
    when asset_class = 'crypto' then true
    when asset_class = 'stock' then
      extract(isodow from at at time zone 'America/New_York') <= 5
      and (at at time zone 'America/New_York')::time >= time '09:30'
      and (at at time zone 'America/New_York')::time < time '16:00'
    else
      -- Forex and metals trade from Sunday 17:00 to Friday 17:00 New York time.
      case extract(isodow from at at time zone 'America/New_York')
        when 6 then false
        when 7 then (at at time zone 'America/New_York')::time >= time '17:00'
        when 5 then (at at time zone 'America/New_York')::time < time '17:00'
        else true
      end
  end
$$;

-- Ask the ledger for credits. Returns how many were granted; never more than the minute or the day allows.
-- Lower tiers stop when the day's reserve is reached, so Tier 1 always has room.
create function reserve_credits(p_provider text, wanted int, p_tier int default 1) returns int
language plpgsql security definer set search_path = public as $$
declare
  lim provider_limits;
  used_minute int;
  used_day int;
  ceiling int;
  granted int;
begin
  select * into lim from provider_limits where provider = p_provider for update;
  if not found or (lim.paused_until is not null and lim.paused_until > now()) then return 0; end if;
  select coalesce(sum(credits), 0) into used_minute from provider_calls where provider = p_provider and called_at > now() - interval '1 minute';
  select coalesce(sum(credits), 0) into used_day from provider_calls
    where provider = p_provider and called_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  ceiling := case when p_tier = 1 then lim.per_day else lim.per_day - (lim.per_day * lim.reserve_pct / 100) end;
  granted := greatest(0, least(wanted, lim.per_minute - used_minute, ceiling - used_day));
  if granted > 0 then
    insert into provider_calls (provider, credits) values (p_provider, granted);
    -- Warn once a day at 70% and 90% of the budget.
    insert into provider_alerts (provider, day, level)
    select p_provider, (now() at time zone 'UTC')::date, l from unnest(array[70, 90]) l
    where (used_day + granted) * 100 >= lim.per_day * l
    on conflict do nothing;
  end if;
  return granted;
end $$;
revoke all on function reserve_credits(text, int, int) from public, anon, authenticated;

create function pause_provider(p_provider text, minutes int, reason text) returns void
language sql security definer set search_path = public as $$
  update provider_limits set paused_until = now() + make_interval(mins => minutes), paused_reason = reason where provider = p_provider;
$$;
revoke all on function pause_provider(text, int, text) from public, anon, authenticated;

alter table latest_prices add column if not exists checked_at timestamptz;

create or replace function refresh_quotes() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  api_key text;
  pending record;
  item jsonb;
  entry jsonb;
  body jsonb;
  due jsonb;
  request bigint;
  granted int;
  wanted int;
begin
  select value into api_key from app_secrets where key = 'twelvedata_api_key';
  if api_key is null then return; end if;

  -- 1. Store the answers to earlier requests, and stop the provider if it refused us.
  for pending in
    select q.request_id, q.assets, h.content, h.status_code
    from quote_requests q join net._http_response h on h.id = q.request_id
  loop
    begin
      body := pending.content::jsonb;
    exception when others then
      body := null;
    end;
    if pending.status_code in (401, 403, 429) or (body is not null and body ->> 'code' in ('401', '403', '429')) then
      -- Honour the refusal: no retry loop. A daily-limit message waits longer than a per-minute one.
      perform pause_provider('twelvedata',
        case when coalesce(body ->> 'message', '') ilike '%day%' then ceil(extract(epoch from (date_trunc('day', now() at time zone 'UTC') + interval '1 day') - (now() at time zone 'UTC')) / 60)::int else 5 end,
        'HTTP ' || pending.status_code || ' ' || left(coalesce(body ->> 'message', ''), 120));
    elsif pending.status_code = 200 and body is not null then
      for entry in select * from jsonb_array_elements(pending.assets) loop
        -- A single symbol comes back as the quote itself; several come back keyed by symbol.
        item := case when body ? 'symbol' then body else body -> (entry ->> 'symbol') end;
        if item is not null and item ? 'close' then
          update latest_prices
          set price = (item ->> 'close')::numeric,
              change_24h_pct = nullif(item ->> 'percent_change', '')::numeric,
              fetched_at = now(),
              checked_at = now(),
              is_sample = false
          where asset_id = (entry ->> 'id')::uuid;
        end if;
      end loop;
    end if;
    delete from quote_requests where request_id = pending.request_id;
  end loop;
  delete from quote_requests where sent_at < now() - interval '10 minutes';
  delete from provider_calls where called_at < now() - interval '3 days';

  -- 2. Work out which assets are due: their market is open and their tier's interval has passed.
  -- A little random jitter keeps assets from all falling due in the same minute.
  select jsonb_agg(jsonb_build_object('id', d.id, 'symbol', d.quote_symbol, 'tier', d.tier) order by d.tier, d.fetched_at)
  into due
  from (
    select a.id, a.quote_symbol, lp.fetched_at,
      case
        when exists (select 1 from signals s where s.asset_id = a.id and s.status in ('active', 'tp1_hit', 'tp2_hit'))
          or exists (select 1 from watchlist_items w where w.asset_id = a.id) then 1
        when exists (select 1 from signals s where s.asset_id = a.id) then 2
        else 3
      end tier
    from assets a join latest_prices lp on lp.asset_id = a.id
    where a.quote_provider = 'twelvedata' and a.is_active
      and market_is_open(a.asset_class::text)
  ) d
  join tier_intervals ti on ti.tier = d.tier
  where d.fetched_at is null or d.fetched_at < now() - make_interval(mins => ti.minutes) + make_interval(secs => random() * 30);
  if due is null then return; end if;

  -- 3. Ask the ledger. Tier 1 is served first; lower tiers stop at the day's reserve.
  wanted := least(jsonb_array_length(due), 8);
  granted := reserve_credits('twelvedata', wanted, (due -> 0 ->> 'tier')::int);
  if granted = 0 then return; end if;
  select jsonb_agg(e) into due from (select e from jsonb_array_elements(due) e limit granted) s;

  select net.http_get(
    url := 'https://api.twelvedata.com/quote?symbol=' ||
      (select string_agg(e ->> 'symbol', ',') from jsonb_array_elements(due) e) ||
      '&apikey=' || api_key
  ) into request;
  insert into quote_requests (request_id, assets) values (request, due);
end $$;
