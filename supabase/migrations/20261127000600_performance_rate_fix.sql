-- TP1 rate is TP1 hits divided by trades entered (trades still open were missing from the old denominator).
create or replace view signal_performance as
  with base as (
    select a.asset_class::text as asset_class, a.symbol, s.direction::text as direction, s.timeframe::text as timeframe,
           coalesce(s.rule, 'unknown') as rule, s.status::text as status, s.highest_tp, s.result_r,
           s.entry_reached_at, s.closed_at
    from signals s join assets a on a.id = s.asset_id
    where not s.is_sample
  )
  select coalesce(asset_class, 'ALL') as asset_class, coalesce(symbol, 'ALL') as symbol, coalesce(rule, 'ALL') as rule,
         coalesce(timeframe, 'ALL') as timeframe, coalesce(direction, 'ALL') as direction,
         count(*) as published,
         count(*) filter (where entry_reached_at is not null) as entered,
         count(*) filter (where status = 'cancelled') as cancelled_before_entry,
         count(*) filter (where status = 'active' and entry_reached_at is null) as waiting_for_entry,
         count(*) filter (where highest_tp >= 1 or status = 'tp3_hit') as reached_tp1,
         count(*) filter (where highest_tp >= 2 or status = 'tp3_hit') as reached_tp2,
         count(*) filter (where highest_tp >= 3 or status = 'tp3_hit') as reached_tp3,
         count(*) filter (where status = 'stopped' and highest_tp = 0) as stopped_out,
         count(*) filter (where status = 'expired') as expired,
         round(count(*) filter (where highest_tp >= 1 or status = 'tp3_hit')::numeric / nullif(count(*) filter (where entry_reached_at is not null), 0) * 100, 1) as tp1_rate_pct,
         round(coalesce(sum(result_r) filter (where entry_reached_at is not null), 0), 2) as net_r,
         round(avg(result_r) filter (where entry_reached_at is not null), 2) as avg_r,
         round((avg(extract(epoch from (closed_at - entry_reached_at)) / 3600) filter (where closed_at is not null and entry_reached_at is not null))::numeric, 1) as avg_hours_in_trade
  from base
  group by grouping sets (
    (), (asset_class), (asset_class, symbol), (rule), (timeframe), (direction),
    (asset_class, rule), (asset_class, timeframe), (asset_class, rule, timeframe), (asset_class, symbol, rule, timeframe, direction)
  );
revoke all on signal_performance from public, anon, authenticated;
