-- Fix pass B4: the figures held to the final exit, with the same period and market filters as the headline, and a second window that starts when the quality
-- gates went live (30 Nov 2026 17:05 UTC). The headline views (signal_stats and friends) are not changed by this migration.
-- Per signed-in person (the same scope as results_scope): their joining date and markets.
insert into vetting_settings (key, asset_class, value)
select 'gates_live_at', null, '2026-11-30T17:05:00Z'
where not exists (select 1 from vetting_settings where key = 'gates_live_at' and asset_class is null);

create or replace view results_strict as
with gates as (
  select coalesce((select value::timestamptz from vetting_settings where key = 'gates_live_at' and asset_class is null limit 1), '-infinity'::timestamptz) as at
), periods(period, span) as (
  values ('7d'::text, '7 days'::interval), ('30d'::text, '30 days'::interval), ('all'::text, '1000 years'::interval)
), windows(win) as (
  values ('full'::text), ('since_gates'::text)
), base as (
  select p.period, w.win, sc.*
  from results_scope sc cross join periods p cross join windows w cross join gates g
  where sc.status in ('tp3_hit', 'stopped', 'expired')
    and sc.closed_at >= now() - p.span
    and (w.win = 'full' or sc.published_at >= g.at)
), grouped as (
  select period, win, coalesce(asset_class, 'all') as asset_class,
    count(*)::int as closed_count,
    count(*) filter (where first_target)::int as wins,
    count(*) filter (where status = 'stopped' and not first_target)::int as losses,
    count(*) filter (where status = 'expired' and not first_target)::int as expired_count,
    round(count(*) filter (where first_target)::numeric / nullif(count(*) filter (where first_target or (status = 'stopped' and not first_target)), 0) * 100, 1) as win_rate,
    round(coalesce(sum(rule_r), 0), 2) as net_r,
    round(avg(rule_r), 2) as avg_r,
    min(closed_at) as closed_from,
    max(closed_at) as closed_to,
    results_metrics(coalesce(jsonb_agg(jsonb_build_object('at', closed_at, 'rule_r', rule_r, 'final_r', final_r, 'first', first_target) order by closed_at, signal_id) filter (where is_trade), '[]'::jsonb)) as m
  from base
  group by grouping sets ((period, win), (period, win, asset_class))
)
select period, win, asset_class, closed_count, wins, losses, expired_count, win_rate, net_r, avg_r,
  (m ->> 'n')::int as strict_n,
  (m ->> 'date_from')::timestamptz as date_from,
  (m ->> 'date_to')::timestamptz as date_to,
  (m ->> 'net_r_final_exit')::numeric as net_r_final_exit,
  (m ->> 'avg_r_final_exit')::numeric as avg_r_final_exit,
  (m ->> 'profit_factor')::numeric as profit_factor,
  (m ->> 'no_losses')::boolean as no_losses,
  (m ->> 'wins_final_exit')::int as wins_final_exit,
  (m ->> 'losses_final_exit')::int as losses_final_exit,
  (m ->> 'max_drawdown_r')::numeric as max_drawdown_r,
  (m ->> 'short_record')::boolean as short_record,
  closed_from,
  closed_to
from grouped;

revoke all on results_strict from public, anon;
grant select on results_strict to authenticated;
