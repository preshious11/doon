-- Weekly staff report: replays every real signal through the confirmation gate as it stands today and stores how many
-- would pass or fail, why, and how each group actually performed. For staff only; the app cannot read it.

-- One source of truth for the gate: gate_check returns why a setup fails, or null when it passes.
create function gate_check(p_rule text, p_side direction, h numeric[], l numeric[], c numeric[], v numeric[]) returns text
language plpgsql immutable as $$
declare n int := coalesce(array_length(c, 1), 0); e200 numeric[]; e50 numeric[]; avgv numeric; pos numeric; a numeric;
begin
  if n < 205 then return 'under 205 bars of history'; end if;
  e200 := ema_series(c, 200);
  e50 := ema_series(c, 50);
  if p_side = 'buy' and not (c[n] > e200[n]) then return 'against the 200-period trend'; end if;
  if p_side = 'sell' and not (c[n] < e200[n]) then return 'against the 200-period trend'; end if;
  if p_side = 'buy' and not (e50[n] > e50[n - 10]) then return '50-period average not rising'; end if;
  if p_side = 'sell' and not (e50[n] < e50[n - 10]) then return '50-period average not falling'; end if;
  if p_rule = 'breakout' then
    select avg(x) into avgv from unnest(v[n - 20:n - 1]) x;
    if avgv is not null and avgv > 0 then
      if v[n] is null or v[n] < 1.5 * avgv then return 'breakout volume under 1.5x average'; end if;
    else
      a := atr_last(h, l, c, 14);
      if a is null or a <= 0 or (h[n] - l[n]) < 1.2 * a then return 'breakout bar under 1.2x ATR (no volume data)'; end if;
    end if;
    pos := (c[n] - l[n]) / nullif(h[n] - l[n], 0);
    if pos is null or (p_side = 'buy' and pos < 0.7) or (p_side = 'sell' and pos > 0.3) then return 'weak close inside the bar'; end if;
  end if;
  return null;
end $$;

create or replace function passes_confirmation(p_rule text, p_side direction, h numeric[], l numeric[], c numeric[], v numeric[]) returns boolean
language sql immutable as $$ select gate_check(p_rule, p_side, h, l, c, v) is null $$;

revoke all on function gate_check(text, direction, numeric[], numeric[], numeric[], numeric[]) from public, anon, authenticated;
revoke all on function passes_confirmation(text, direction, numeric[], numeric[], numeric[], numeric[]) from public, anon, authenticated;

create table signal_gate_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  scope text not null,                -- 'last_7_days' or 'all_time'
  total int not null,
  passed int not null,
  failed int not null,
  reasons jsonb not null,             -- {reason: count} for the failures
  by_slice jsonb not null,            -- [{asset_class, rule, timeframe, pass, fail}]
  pass_performance jsonb not null,    -- of the signals that would pass
  fail_performance jsonb not null,    -- of the signals that would fail
  note text not null default 'Replay of real signals through today''s gate. Results are in R; small samples prove nothing.'
);
alter table signal_gate_reports enable row level security;
revoke all on signal_gate_reports from public, anon, authenticated;

create function perf_json(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'signals', count(*),
    'entered', count(*) filter (where entry_reached_at is not null),
    'reached_tp1', count(*) filter (where entry_reached_at is not null and (highest_tp >= 1 or status = 'tp3_hit')),
    'stopped_out', count(*) filter (where entry_reached_at is not null and status = 'stopped' and highest_tp = 0),
    'net_r', round(coalesce(sum(result_r) filter (where entry_reached_at is not null), 0), 2),
    'avg_r', round(avg(result_r) filter (where entry_reached_at is not null), 2))
  from signals where id = any(p_ids)
$$;
revoke all on function perf_json(uuid[]) from public, anon, authenticated;

create function gate_replay_report() returns int
language plpgsql security definer set search_path = public as $$
declare
  r record; h numeric[]; l numeric[]; cl numeric[]; v numeric[]; v_why text; sc text; made int := 0; scope_since timestamptz;
begin
  create temp table if not exists gate_replay_tmp (signal_id uuid, published_at timestamptz, asset_class text, rule text, timeframe text, why text) on commit drop;
  truncate gate_replay_tmp;
  for r in
    select s.id, s.published_at, a.asset_class::text ac, coalesce(s.rule, k.rule) rule, s.timeframe::text tf, s.direction, s.asset_id, k.candle_open_time
    from signals s join assets a on a.id = s.asset_id join signal_candidates k on k.id = s.candidate_id
    where not s.is_sample and coalesce(s.rule, k.rule) is not null
  loop
    select array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time), array_agg(x.close order by x.open_time), array_agg(x.volume order by x.open_time)
    into h, l, cl, v
    from (select open_time, high, low, close, volume from candles
          where asset_id = r.asset_id and timeframe = r.tf::timeframe and is_final and open_time <= r.candle_open_time
          order by open_time desc limit 250) x;
    v_why := gate_check(r.rule, r.direction, h, l, cl, v);
    insert into gate_replay_tmp values (r.id, r.published_at, r.ac, r.rule, r.tf, v_why);
  end loop;

  foreach sc in array array['last_7_days', 'all_time'] loop
    scope_since := case sc when 'last_7_days' then now() - interval '7 days' else '-infinity' end;
    insert into signal_gate_reports (scope, total, passed, failed, reasons, by_slice, pass_performance, fail_performance)
    select sc,
      count(*)::int,
      (count(*) filter (where why is null))::int,
      (count(*) filter (where why is not null))::int,
      coalesce((select jsonb_object_agg(w, n) from (select why w, count(*) n from gate_replay_tmp where published_at >= scope_since and why is not null group by 1) q), '{}'::jsonb),
      coalesce((select jsonb_agg(jsonb_build_object('asset_class', asset_class, 'rule', rule, 'timeframe', timeframe, 'pass', p, 'fail', f) order by asset_class, rule, timeframe)
                from (select asset_class, rule, timeframe, count(*) filter (where why is null) p, count(*) filter (where why is not null) f
                      from gate_replay_tmp where published_at >= scope_since group by 1, 2, 3) q), '[]'::jsonb),
      perf_json(coalesce(array_agg(signal_id) filter (where why is null), '{}')),
      perf_json(coalesce(array_agg(signal_id) filter (where why is not null), '{}'))
    from gate_replay_tmp where published_at >= scope_since;
    made := made + 1;
  end loop;
  return made;
end $$;
revoke all on function gate_replay_report() from public, anon, authenticated;

-- Every Monday at 06:00 UTC.
select cron.schedule('weekly-gate-report', '0 6 * * 1', $$select gate_replay_report()$$);
