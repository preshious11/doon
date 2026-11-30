-- Context numbers that are not signals. For now one: the Bitcoin fear and greed index from Alternative.me, filled by the run-pipeline function
-- every three hours. Only the function (service role) writes; signed-in people read.
create table market_context (
  key text primary key,
  value numeric not null,
  label text not null,
  observed_at timestamptz not null,   -- when the source says it was updated
  fetched_at timestamptz not null default now(),
  source text not null
);
alter table market_context enable row level security;
create policy market_context_read on market_context for select to authenticated using (true);
revoke all on market_context from anon, authenticated;
grant select on market_context to authenticated;
