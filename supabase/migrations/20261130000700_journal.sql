-- A person's own trade journal. One entry per signal they say they took. The entry holds only their own words and result; the signal's levels
-- and outcome are read from the signal itself, so no price is stored here.
create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,   -- deleting the account deletes the journal (delete_my_account)
  signal_id uuid not null references signals(id),
  note text not null default '' check (length(note) <= 1000),
  user_result_r numeric(8, 2) check (user_result_r between -1000 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, signal_id)
);
create index journal_entries_user on journal_entries (user_id, created_at desc);
alter table journal_entries enable row level security;
create policy journal_select on journal_entries for select to authenticated using (user_id = auth.uid());
create policy journal_insert on journal_entries for insert to authenticated with check (user_id = auth.uid());
create policy journal_update on journal_entries for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy journal_delete on journal_entries for delete to authenticated using (user_id = auth.uid());
revoke all on journal_entries from anon, authenticated;
grant select, insert (signal_id, note, user_result_r), delete on journal_entries to authenticated;
grant update (note, user_result_r) on journal_entries to authenticated;
-- user_id defaults to the signed-in person, so the app never has to send it.
alter table journal_entries alter column user_id set default auth.uid();
grant insert (user_id) on journal_entries to authenticated;
create trigger journal_updated before update on journal_entries for each row execute function set_updated_at();

-- The journal with each signal's own levels and outcome. The outcome (R) is filled in automatically when the signal closes.
create view journal_view as
select j.id, j.signal_id, j.note, j.user_result_r, j.created_at, j.updated_at,
       a.symbol, a.asset_class::text as asset_class, s.direction::text as direction, s.timeframe::text as timeframe,
       s.entry_price, s.stop_loss, s.tp1, s.tp2, s.tp3,
       s.status::text as status, s.closed_at, s.highest_tp,
       (s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null) as is_closed,
       case when s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null then coalesce(s.result_r, 0) end as outcome_r
from journal_entries j
join signals s on s.id = j.signal_id
join assets a on a.id = s.asset_id
where j.user_id = auth.uid();

-- A short personal summary: trades taken, the signals' total R on those that closed, and the share that reached the first target, with its sample.
create view journal_summary as
select count(*)::int as trades,
       count(*) filter (where is_closed)::int as closed,
       case when count(*) filter (where is_closed) > 0 then round(sum(outcome_r) filter (where is_closed), 2) end as total_r,
       count(*) filter (where is_closed and (highest_tp >= 1 or status = 'tp3_hit'))::int as first_target_count,
       case when count(*) filter (where is_closed) > 0
            then round(100.0 * count(*) filter (where is_closed and (highest_tp >= 1 or status = 'tp3_hit')) / count(*) filter (where is_closed), 1) end as first_target_rate,
       min(closed_at) filter (where is_closed) as date_from,
       max(closed_at) filter (where is_closed) as date_to,
       (count(*) filter (where is_closed) < 30) as short_record
from journal_view;

grant select on journal_view, journal_summary to authenticated;
revoke all on journal_view, journal_summary from anon;
