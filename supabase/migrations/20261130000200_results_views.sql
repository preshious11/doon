-- New results views. They sit beside signal_stats and change nothing in it: same scope (a person's markets, signals published after they joined,
-- no sample signals), same closed statuses. Everything is calculated from the signals table.
--
-- Two kinds of R are kept side by side:
--   rule_r  the number signal_stats uses: R of the highest target reached before the stop.
--   final_r the result if the trade is held to its final exit:
--             stopped    -> -1 (loss at the stop, even if an earlier target was reached)
--             tp3_hit    -> R of the last target the signal has (reward over risk)
--             expired    -> the market price when it expired, as R from the entry (negative below the entry for a buy)
--           never entered (cancelled, or expired before entry) signals have no R: they are counted, not averaged.

create function results_metrics(trades jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare r record;
begin
  with x as (
    select ord, (e->>'at')::timestamptz as at, (e->>'rule_r')::numeric as rule_r, (e->>'final_r')::numeric as final_r, (e->>'first')::boolean as first
    from jsonb_array_elements(trades) with ordinality a(e, ord)
  ), c as (
    select *, coalesce(sum(final_r) over (order by at, ord), 0) as cum from x
  ), d as (
    select *, greatest(0, max(cum) over (order by at, ord)) - cum as drawdown from c
  )
  select count(*)::int as n,
         min(at) as date_from, max(at) as date_to,
         count(*) filter (where first)::int as first_count,
         avg(rule_r) as avg_rule, avg(final_r) as avg_final, count(final_r)::int as n_final,
         coalesce(sum(final_r) filter (where final_r > 0), 0) as pos, coalesce(sum(final_r) filter (where final_r < 0), 0) as neg,
         count(*) filter (where final_r > 0)::int as wins, count(*) filter (where final_r < 0)::int as losses,
         coalesce(sum(final_r), 0) as net, coalesce(max(drawdown), 0) as dd
  into r from d;

  return jsonb_build_object(
    'n', r.n,
    'date_from', r.date_from, 'date_to', r.date_to,
    'first_target_count', r.first_count,
    'first_target_rate', case when r.n > 0 then round(100.0 * r.first_count / r.n, 1) end,
    'avg_r_rule', round(r.avg_rule, 2),
    'avg_r_final_exit', round(r.avg_final, 2),
    'n_final_exit', r.n_final,
    'net_r_final_exit', case when r.n > 0 then round(r.net, 2) end,
    'wins_final_exit', r.wins, 'losses_final_exit', r.losses,
    'profit_factor', case when r.neg < 0 then round(r.pos / abs(r.neg), 2) end,
    'no_losses', r.n > 0 and r.neg = 0,
    'max_drawdown_r', case when r.n > 0 then round(r.dd, 2) end,
    'short_record', r.n < 30
  );
end $$;
revoke all on function results_metrics(jsonb) from public, anon, authenticated;

-- One row per signal in the person's scope that has finished (reached its last target, was stopped, expired or was cancelled).
create view results_scope as
with me as (select p.id, p.created_at as joined_at from profiles p where p.id = auth.uid())
select s.id as signal_id, s.rule, s.timeframe::text as timeframe, a.asset_class::text as asset_class, s.status::text as status, s.closed_at,
       (s.entry_reached_at is not null) as entered,
       (s.entry_reached_at is not null and s.status in ('tp3_hit', 'stopped', 'expired')) as is_trade,
       coalesce(s.result_r, 0) as rule_r,
       ((s.highest_tp >= 1) or s.status = 'tp3_hit') as first_target,
       case
         when s.entry_reached_at is null then null
         when s.status = 'stopped' then -1::numeric
         when s.status = 'tp3_hit' then round(abs(coalesce(s.tp3, s.tp2, s.tp1) - s.entry_price) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
         when s.status = 'expired' then (
           select round((case when s.direction = 'buy' then e.price - s.entry_price else s.entry_price - e.price end) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
           from signal_events e where e.signal_id = s.id and e.kind = 'expired' and e.price is not null order by e.occurred_at desc limit 1)
       end as final_r
from signals s
join assets a on a.id = s.asset_id
join me on s.published_at >= me.joined_at
where not s.is_sample
  and s.status in ('tp3_hit', 'stopped', 'expired', 'cancelled')
  and s.closed_at is not null
  and a.asset_class in (select um.asset_class from user_markets um where um.user_id = me.id);

-- The trades that were entered and finished, in the order they closed, with the running total of R.
create view results_equity_curve as
select row_number() over (order by closed_at, signal_id)::int as n,
       signal_id, rule, timeframe, closed_at, rule_r, final_r,
       sum(rule_r) over (order by closed_at, signal_id) as cumulative_r_rule,
       sum(final_r) over (order by closed_at, signal_id) as cumulative_r_final_exit
from results_scope where is_trade;

-- Totals, then per rule, then per timeframe: every row carries its own sample size and date range.
create view results_summary as
with groups as (
  select 'all'::text as dimension, 'all'::text as key, * from results_scope
  union all select 'rule', coalesce(rule, 'unknown'), * from results_scope
  union all select 'timeframe', timeframe, * from results_scope
), agg as (
  select dimension, key,
         results_metrics(coalesce(jsonb_agg(jsonb_build_object('at', closed_at, 'rule_r', rule_r, 'final_r', final_r, 'first', first_target) order by closed_at, signal_id) filter (where is_trade), '[]'::jsonb)) as m,
         count(*) filter (where status = 'cancelled')::int as cancelled_count,
         count(*) filter (where status = 'expired')::int as expired_count,
         count(*) filter (where not entered)::int as never_entered_count
  from groups group by dimension, key
)
select dimension, key,
       (m->>'n')::int as n,
       (m->>'date_from')::timestamptz as date_from, (m->>'date_to')::timestamptz as date_to,
       (m->>'first_target_count')::int as first_target_count,
       (m->>'first_target_rate')::numeric as first_target_rate,
       (m->>'avg_r_rule')::numeric as avg_r_rule,
       (m->>'avg_r_final_exit')::numeric as avg_r_final_exit,
       (m->>'net_r_final_exit')::numeric as net_r_final_exit,
       (m->>'wins_final_exit')::int as wins_final_exit, (m->>'losses_final_exit')::int as losses_final_exit,
       (m->>'profit_factor')::numeric as profit_factor, (m->>'no_losses')::boolean as no_losses,
       (m->>'max_drawdown_r')::numeric as max_drawdown_r,
       (m->>'short_record')::boolean as short_record,
       cancelled_count, expired_count, never_entered_count
from agg
union all
-- A person with nothing in scope still gets the "all" row, so the app can show a plain empty record.
select 'all', 'all', 0, null, null, 0, null, null, null, null, 0, 0, null, false, null, true, 0, 0, 0
where not exists (select 1 from agg);

grant select on results_scope, results_equity_curve, results_summary to authenticated;
revoke all on results_scope, results_equity_curve, results_summary from anon;
