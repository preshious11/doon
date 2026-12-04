-- Restores the statistics views without the provenance filter and removes the column (the marks on the 10 signals are lost; nothing else changes).
-- results_scope keeps its extra published_at column: a view cannot lose a column in place and nothing depends on it being absent.
drop view if exists results_strict;
create or replace view results_scope as
 WITH me AS (
         SELECT p.id,
            p.created_at AS joined_at
           FROM profiles p
          WHERE (p.id = auth.uid())
        )
 SELECT s.id AS signal_id,
    s.rule,
    (s.timeframe)::text AS timeframe,
    (a.asset_class)::text AS asset_class,
    (s.status)::text AS status,
    s.closed_at,
    (s.entry_reached_at IS NOT NULL) AS entered,
    ((s.entry_reached_at IS NOT NULL) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status]))) AS is_trade,
    COALESCE(s.result_r, (0)::numeric) AS rule_r,
    ((s.highest_tp >= 1) OR (s.status = 'tp3_hit'::signal_status)) AS first_target,
        CASE
            WHEN (s.entry_reached_at IS NULL) THEN NULL::numeric
            WHEN (s.status = 'stopped'::signal_status) THEN (- (1)::numeric)
            WHEN (s.status = 'tp3_hit'::signal_status) THEN round((abs((COALESCE(s.tp3, s.tp2, s.tp1) - s.entry_price)) / NULLIF(abs((s.entry_price - s.stop_loss)), (0)::numeric)), 4)
            WHEN (s.status = 'expired'::signal_status) THEN ( SELECT round((
                    CASE
                        WHEN (s.direction = 'buy'::direction) THEN (e.price - s.entry_price)
                        ELSE (s.entry_price - e.price)
                    END / NULLIF(abs((s.entry_price - s.stop_loss)), (0)::numeric)), 4) AS round
               FROM signal_events e
              WHERE ((e.signal_id = s.id) AND (e.kind = 'expired'::signal_event_kind) AND (e.price IS NOT NULL))
              ORDER BY e.occurred_at DESC
             LIMIT 1)
            ELSE NULL::numeric
        END AS final_r,
    s.published_at
   FROM ((signals s
     JOIN assets a ON ((a.id = s.asset_id)))
     JOIN me ON ((s.published_at >= me.joined_at)))
  WHERE (((NOT s.is_sample) AND true) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status, 'cancelled'::signal_status])) AND (s.closed_at IS NOT NULL) AND (a.asset_class IN ( SELECT um.asset_class
           FROM user_markets um
          WHERE (um.user_id = me.id))));

create or replace view signal_stats as
 WITH periods(period, span) AS (
         VALUES ('7d'::text,'7 days'::interval), ('30d'::text,'30 days'::interval), ('all'::text,'1000 years'::interval)
        ), me AS (
         SELECT p.id,
            p.created_at AS joined_at
           FROM profiles p
          WHERE (p.id = auth.uid())
        ), real_closed AS (
         SELECT s.id,
            (a.asset_class)::text AS asset_class,
            a.symbol,
            s.closed_at,
            ((s.highest_tp >= 1) OR (s.status = 'tp3_hit'::signal_status)) AS is_win,
            ((s.status = 'stopped'::signal_status) AND (s.highest_tp = 0)) AS is_loss,
            ((s.status = 'expired'::signal_status) AND (s.highest_tp = 0)) AS is_expired,
            COALESCE(s.result_r, (0)::numeric) AS result_r
           FROM ((signals s
             JOIN assets a ON ((a.id = s.asset_id)))
             JOIN me ON ((s.published_at >= me.joined_at)))
          WHERE ((NOT s.is_sample) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status])) AND (s.closed_at IS NOT NULL) AND (a.asset_class IN ( SELECT um.asset_class
                   FROM user_markets um
                  WHERE (um.user_id = me.id))))
        ), bucketed AS (
         SELECT p.period,
            COALESCE(rc.asset_class, 'all'::text) AS asset_class,
            COALESCE(rc.symbol, 'all'::text) AS symbol,
            (count(rc.id))::integer AS closed_count,
            (count(*) FILTER (WHERE rc.is_win))::integer AS wins,
            (count(*) FILTER (WHERE rc.is_loss))::integer AS losses,
            (count(*) FILTER (WHERE rc.is_expired))::integer AS expired_count,
            round((((count(*) FILTER (WHERE rc.is_win))::numeric / (NULLIF(count(*) FILTER (WHERE (rc.is_win OR rc.is_loss)), 0))::numeric) * (100)::numeric), 1) AS win_rate,
            round(COALESCE(sum(rc.result_r), (0)::numeric), 2) AS net_r,
            round(avg(rc.result_r), 2) AS avg_r
           FROM (periods p
             JOIN real_closed rc ON ((rc.closed_at >= (now() - p.span))))
          GROUP BY GROUPING SETS ((p.period), (p.period, rc.asset_class), (p.period, rc.asset_class, rc.symbol))
        )
 SELECT period,
    asset_class,
    symbol,
    closed_count,
    wins,
    losses,
    expired_count,
    win_rate,
    net_r,
    avg_r
   FROM bucketed;

create or replace view signal_stats_global as
 WITH periods(period, span) AS (
         VALUES ('7d'::text,'7 days'::interval), ('30d'::text,'30 days'::interval), ('all'::text,'1000 years'::interval)
        ), real_closed AS (
         SELECT s.id,
            (a.asset_class)::text AS asset_class,
            a.symbol,
            s.closed_at,
            ((s.highest_tp >= 1) OR (s.status = 'tp3_hit'::signal_status)) AS is_win,
            ((s.status = 'stopped'::signal_status) AND (s.highest_tp = 0)) AS is_loss,
            ((s.status = 'expired'::signal_status) AND (s.highest_tp = 0)) AS is_expired,
            COALESCE(s.result_r, (0)::numeric) AS result_r
           FROM (signals s
             JOIN assets a ON ((a.id = s.asset_id)))
          WHERE ((NOT s.is_sample) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status])) AND (s.closed_at IS NOT NULL))
        ), bucketed AS (
         SELECT p.period,
            COALESCE(rc.asset_class, 'all'::text) AS asset_class,
            COALESCE(rc.symbol, 'all'::text) AS symbol,
            (count(rc.id))::integer AS closed_count,
            (count(*) FILTER (WHERE rc.is_win))::integer AS wins,
            (count(*) FILTER (WHERE rc.is_loss))::integer AS losses,
            (count(*) FILTER (WHERE rc.is_expired))::integer AS expired_count,
            round((((count(*) FILTER (WHERE rc.is_win))::numeric / (NULLIF(count(*) FILTER (WHERE (rc.is_win OR rc.is_loss)), 0))::numeric) * (100)::numeric), 1) AS win_rate,
            round(COALESCE(sum(rc.result_r), (0)::numeric), 2) AS net_r,
            round(avg(rc.result_r), 2) AS avg_r
           FROM (periods p
             JOIN real_closed rc ON ((rc.closed_at >= (now() - p.span))))
          GROUP BY GROUPING SETS ((p.period), (p.period, rc.asset_class), (p.period, rc.asset_class, rc.symbol))
        )
 SELECT period,
    asset_class,
    symbol,
    closed_count,
    wins,
    losses,
    expired_count,
    win_rate,
    net_r,
    avg_r
   FROM bucketed;

alter table signals drop column if exists provenance;
