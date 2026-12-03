-- Fix pass: provenance. Ten signals were published in one bulk action on 26 Nov 2026 with candidates created before their candles existed
-- (who ran it cannot be determined). They stay in the database untouched and are marked manual_backfill; the statistics views leave them out.
alter table signals add column if not exists provenance text not null default 'pipeline' check (provenance in ('pipeline', 'manual_backfill'));
update signals set provenance = 'manual_backfill' where id in (
  '0d2a38f9-0247-4974-89df-381425a55452',
  '2498ca6b-4e2c-40a9-8285-8e8f5ede1a34',
  '513ba571-da53-4337-a551-26c263feb4e2',
  'c22191e7-f939-4465-bfb6-daee32a1ebda',
  'e22ec820-59d6-4e56-a177-23e635f7b312',
  '9202d3c5-de1e-4ced-b796-ef815daa6270',
  '7df2034c-1f12-47c2-9e1b-b7ca3244aec6',
  '5a46807b-7773-4126-b196-a31ed6bc58f7',
  '30307ed0-5718-4eee-9241-fe04a2896eb1',
  '7f5b144a-c9cd-419a-9283-e39899e7e4fd'
);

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
  WHERE (((NOT s.is_sample) AND (s.provenance = 'pipeline')) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status, 'cancelled'::signal_status])) AND (s.closed_at IS NOT NULL) AND (a.asset_class IN ( SELECT um.asset_class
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
          WHERE (((NOT s.is_sample) AND (s.provenance = 'pipeline')) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status])) AND (s.closed_at IS NOT NULL) AND (a.asset_class IN ( SELECT um.asset_class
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
          WHERE (((NOT s.is_sample) AND (s.provenance = 'pipeline')) AND (s.status = ANY (ARRAY['tp3_hit'::signal_status, 'stopped'::signal_status, 'expired'::signal_status])) AND (s.closed_at IS NOT NULL))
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
