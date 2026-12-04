-- Fix pass: a log of every request sent to the text provider, so the real number per day can be measured against the quota.
create table if not exists ai_requests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  model text not null,
  kind text not null check (kind in ('explanation', 'close')),
  status int,
  ok boolean not null,
  ms int,
  rate_limited boolean not null default false
);
create index if not exists ai_requests_at on ai_requests (at);
alter table ai_requests enable row level security;
revoke all on ai_requests from public, anon, authenticated;

-- Requests per UTC day, by model and kind, with how many were refused for the rate limit.
create or replace view ai_requests_per_day as
select (at at time zone 'UTC')::date as day, model, kind, count(*) as requests, count(*) filter (where ok) as ok, count(*) filter (where rate_limited) as rate_limited
from ai_requests group by 1, 2, 3 order by 1 desc, 2, 3;
revoke all on ai_requests_per_day from public, anon, authenticated;
