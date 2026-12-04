-- The live record since the quality checks: how many closed signals are counted so far (all markets, all people), and how they did held to the final exit.
-- Same rules as results_scope: real signals only, entered and finished (target 3, stopped or expired), not the marked backfill. The target (100) is a setting.
insert into vetting_settings (key, asset_class, value)
select 'live_record_target', null, '100' where not exists (select 1 from vetting_settings where key = 'live_record_target' and asset_class is null);

create or replace view live_record as
with gates as (
  select coalesce((select value::timestamptz from vetting_settings where key = 'gates_live_at' and asset_class is null limit 1), '-infinity'::timestamptz) as at
), target as (
  select coalesce((select value::int from vetting_settings where key = 'live_record_target' and asset_class is null limit 1), 100) as n
), t as (
  select s.id, s.closed_at, coalesce(s.result_r, 0) as rule_r, ((s.highest_tp >= 1) or s.status = 'tp3_hit') as first_target,
    case
      when s.status = 'stopped' then -1::numeric
      when s.status = 'tp3_hit' then round(abs(coalesce(s.tp3, s.tp2, s.tp1) - s.entry_price) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
      when s.status = 'expired' then (
        select round((case when s.direction = 'buy' then e.price - s.entry_price else s.entry_price - e.price end) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
        from signal_events e where e.signal_id = s.id and e.kind = 'expired' and e.price is not null order by e.occurred_at desc limit 1)
    end as final_r
  from signals s, gates g
  where not s.is_sample and s.provenance = 'pipeline' and s.entry_reached_at is not null
    and s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null and s.published_at >= g.at
), m as (
  select results_metrics(coalesce((select jsonb_agg(jsonb_build_object('at', closed_at, 'rule_r', rule_r, 'final_r', final_r, 'first', first_target) order by closed_at, id) from t), '[]'::jsonb)) as j
)
select (select n from target) as target,
  (j ->> 'n')::int as closed_count,
  (j ->> 'date_from')::timestamptz as date_from,
  (j ->> 'date_to')::timestamptz as date_to,
  (j ->> 'net_r_final_exit')::numeric as net_r_final_exit,
  (j ->> 'avg_r_final_exit')::numeric as avg_r_final_exit,
  (j ->> 'profit_factor')::numeric as profit_factor,
  (j ->> 'no_losses')::boolean as no_losses,
  (j ->> 'max_drawdown_r')::numeric as max_drawdown_r
from m;
revoke all on live_record from public, anon;
grant select on live_record to authenticated;

insert into app_copy (key, locale, text, version, max_len) values
  ('stats.live.title', 'en', 'Live record since the quality checks', 1, 60),
  ('stats.live.line', 'en', '{n} of {target} closed signals counted. Held to the final exit: {net}, profit factor {pf}.', 1, 120),
  ('stats.live.none', 'en', 'No closed signals counted yet.', 1, 60),
  ('stats.live.note', 'en', 'All markets, all signals, not only yours. The 100 is where the record starts to say something.', 1, 120),
  ('journal.totalR', 'en', 'Total result', 1, 20)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
