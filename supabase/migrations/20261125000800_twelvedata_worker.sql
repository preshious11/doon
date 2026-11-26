-- Server-side price job. Every minute the database asks Twelve Data for the stalest quotes and stores them in
-- latest_prices; apps hear about the change through Realtime. The API key lives in app_secrets, which no
-- signed-in user can read, so it never reaches the phone.
--
-- Twelve Data's free plan allows 8 credits a minute and a quote costs 1 credit per symbol, so each run refreshes
-- the 8 oldest prices. With about 16 assets on this feed, each one updates every couple of minutes. That is
-- near-real-time, not real time; a paid plan or a different provider is needed for faster updates.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table app_secrets (
  key text primary key,
  value text not null
);
alter table app_secrets enable row level security;
revoke all on app_secrets from anon, authenticated;

create table quote_requests (
  request_id bigint primary key,
  assets jsonb not null,
  sent_at timestamptz not null default now()
);
alter table quote_requests enable row level security;
revoke all on quote_requests from anon, authenticated;

alter table assets drop constraint assets_quote_provider_check;
alter table assets add constraint assets_quote_provider_check check (quote_provider in ('binance', 'yahoo', 'twelvedata'));

-- Forex, metals, oil and US stocks come from Twelve Data. Indices stay on the interim feed until the plan covers them.
update assets set quote_provider = 'twelvedata', quote_symbol = case symbol when 'USOIL' then 'WTI/USD' else symbol end
where asset_class in ('forex', 'commodity', 'stock');

create function refresh_quotes() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  api_key text;
  pending record;
  item jsonb;
  entry jsonb;
  body jsonb;
  stalest jsonb;
  request bigint;
begin
  select value into api_key from app_secrets where key = 'twelvedata_api_key';
  if api_key is null then return; end if;

  -- 1. Store the answers to earlier requests.
  for pending in
    select q.request_id, q.assets, h.content, h.status_code
    from quote_requests q join net._http_response h on h.id = q.request_id
  loop
    if pending.status_code = 200 and pending.content is not null then
      body := pending.content::jsonb;
      for entry in select * from jsonb_array_elements(pending.assets) loop
        -- A single symbol comes back as the quote itself; several come back keyed by symbol.
        item := case when body ? 'symbol' then body else body -> (entry ->> 'symbol') end;
        if item is not null and item ? 'close' then
          update latest_prices
          set price = (item ->> 'close')::numeric,
              change_24h_pct = nullif(item ->> 'percent_change', '')::numeric,
              fetched_at = now(),
              is_sample = false
          where asset_id = (entry ->> 'id')::uuid;
        end if;
      end loop;
    end if;
    delete from quote_requests where request_id = pending.request_id;
  end loop;
  delete from quote_requests where sent_at < now() - interval '10 minutes';

  -- 2. Ask for the next batch: the eight prices that were updated longest ago.
  select jsonb_agg(jsonb_build_object('id', s.id, 'symbol', s.quote_symbol))
  into stalest
  from (
    select a.id, a.quote_symbol
    from assets a join latest_prices lp on lp.asset_id = a.id
    where a.quote_provider = 'twelvedata' and a.is_active
    order by lp.fetched_at asc
    limit 8
  ) s;
  if stalest is null then return; end if;

  select net.http_get(
    url := 'https://api.twelvedata.com/quote?symbol=' ||
      (select string_agg(e ->> 'symbol', ',') from jsonb_array_elements(stalest) e) ||
      '&apikey=' || api_key
  ) into request;
  insert into quote_requests (request_id, assets) values (request, stalest);
end $$;

revoke all on function refresh_quotes() from public, anon, authenticated;

select cron.schedule('refresh-quotes', '* * * * *', $$select refresh_quotes()$$);

alter publication supabase_realtime add table latest_prices;
