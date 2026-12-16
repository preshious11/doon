-- Egress ledger: records every production DB script run with actual byte counts.
-- Written by prod-gate.js (record()), trimmed to 90 days on insert.
-- The local JSONL file (~/doon-backups/egress-ledger.jsonl) is the primary record;
-- this table is a secondary copy that survives a local file reset.

create table if not exists public.egress_ledger (
  id          bigint generated always as identity primary key,
  day         date        not null default current_date,
  script      text        not null,
  bytes       bigint      not null check (bytes >= 0),
  forced      boolean     not null default false,
  recorded_at timestamptz not null default now()
);

-- Index for the most common query: sum by day for recent entries.
create index if not exists egress_ledger_day_idx on public.egress_ledger (day desc);

comment on table public.egress_ledger is
  'One row per production script run; bytes = actual wire bytes measured by MeteredClient.';

-- Only the postgres (service) role and service_role can read or write this table.
-- anon and authenticated have no access.
alter table public.egress_ledger enable row level security;

revoke all on public.egress_ledger from anon, authenticated;
grant select, insert, delete on public.egress_ledger to service_role;

-- Also fix the missing REVOKE from the egress guard functions created in earlier migrations.
-- check_egress_guard() must not be callable via the API roles.
revoke all on function public.check_egress_guard() from public, anon, authenticated;
