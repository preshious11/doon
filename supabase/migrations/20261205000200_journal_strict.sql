-- Release pass 1.2: the Journal shows the final-exit result next to the best-target total, with the same sample size and dates.
-- Columns are only added at the end of both views, so nothing that reads them changes.
create or replace view journal_view as
select j.id, j.signal_id, j.note, j.user_result_r, j.created_at, j.updated_at,
       a.symbol, a.asset_class::text as asset_class, s.direction::text as direction, s.timeframe::text as timeframe,
       s.entry_price, s.stop_loss, s.tp1, s.tp2, s.tp3,
       s.status::text as status, s.closed_at, s.highest_tp,
       (s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null) as is_closed,
       case when s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null then coalesce(s.result_r, 0) end as outcome_r,
       case
         when s.entry_reached_at is null then null
         when s.status = 'stopped' then -1::numeric
         when s.status = 'tp3_hit' then round(abs(coalesce(s.tp3, s.tp2, s.tp1) - s.entry_price) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
         when s.status = 'expired' then (
           select round((case when s.direction = 'buy' then e.price - s.entry_price else s.entry_price - e.price end) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
           from signal_events e where e.signal_id = s.id and e.kind = 'expired' and e.price is not null order by e.occurred_at desc limit 1)
       end as final_exit_r
from journal_entries j
join signals s on s.id = j.signal_id
join assets a on a.id = s.asset_id
where j.user_id = auth.uid();

create or replace view journal_summary as
select count(*)::int as trades,
       count(*) filter (where is_closed)::int as closed,
       case when count(*) filter (where is_closed) > 0 then round(sum(outcome_r) filter (where is_closed), 2) end as total_r,
       count(*) filter (where is_closed and (highest_tp >= 1 or status = 'tp3_hit'))::int as first_target_count,
       case when count(*) filter (where is_closed) > 0
            then round(100.0 * count(*) filter (where is_closed and (highest_tp >= 1 or status = 'tp3_hit')) / count(*) filter (where is_closed), 1) end as first_target_rate,
       min(closed_at) filter (where is_closed) as date_from,
       max(closed_at) filter (where is_closed) as date_to,
       (count(*) filter (where is_closed) < 30) as short_record,
       case when count(*) filter (where is_closed and final_exit_r is not null) > 0 then round(sum(final_exit_r) filter (where is_closed), 2) end as final_exit_total_r,
       count(*) filter (where is_closed and final_exit_r is not null)::int as final_exit_n
from journal_view;
grant select on journal_view, journal_summary to authenticated;
revoke all on journal_view, journal_summary from anon;

insert into app_copy (key, locale, text, version, max_len)
values ('journal.finalExit', 'en', 'Held to the final exit', 1, 30)
on conflict (key, locale) do nothing;
