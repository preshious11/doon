-- test: no closed signals gives an empty record, never an error or a made-up number
do $$
declare m jsonb := results_metrics('[]'::jsonb);
begin
  assert (m->>'n')::int = 0, 'no trades';
  assert m->'first_target_rate' = 'null'::jsonb and m->'profit_factor' = 'null'::jsonb and m->'max_drawdown_r' = 'null'::jsonb, 'nothing is calculated from nothing';
  assert (m->>'no_losses')::boolean = false, 'no losses yet is not claimed for an empty record';
  assert (m->>'short_record')::boolean, 'the record is short';
end $$;

-- test: one signal that reached the first target and then stopped out does not flatter the record
do $$
declare m jsonb := results_metrics('[{"at":"2026-11-01T10:00:00Z","rule_r":1,"final_r":-1,"first":true}]'::jsonb);
begin
  assert (m->>'n')::int = 1, 'one trade';
  assert (m->>'first_target_rate')::numeric = 100.0, 'it did reach the first target';
  assert (m->>'avg_r_rule')::numeric = 1.00 and (m->>'avg_r_final_exit')::numeric = -1.00, 'but held to its final exit it lost 1R';
  assert (m->>'profit_factor')::numeric = 0.00 and (m->>'no_losses')::boolean = false, 'profit factor 0 with a loss';
  assert (m->>'max_drawdown_r')::numeric = 1.00, 'drawdown 1R from the start';
end $$;

-- test: no losses shows no infinity; only losses shows profit factor 0
do $$
declare w jsonb := results_metrics('[{"at":"2026-11-01T10:00:00Z","rule_r":2,"final_r":2,"first":true},{"at":"2026-11-02T10:00:00Z","rule_r":3,"final_r":3,"first":true},{"at":"2026-11-03T10:00:00Z","rule_r":1,"final_r":1,"first":true}]'::jsonb);
        l jsonb := results_metrics('[{"at":"2026-11-01T10:00:00Z","rule_r":-1,"final_r":-1,"first":false},{"at":"2026-11-02T10:00:00Z","rule_r":-1,"final_r":-1,"first":false},{"at":"2026-11-03T10:00:00Z","rule_r":-1,"final_r":-1,"first":false}]'::jsonb);
begin
  assert w->'profit_factor' = 'null'::jsonb and (w->>'no_losses')::boolean, 'no losses yet';
  assert (w->>'max_drawdown_r')::numeric = 0 and (w->>'net_r_final_exit')::numeric = 6.00, 'no drawdown, 6R';
  assert (l->>'profit_factor')::numeric = 0.00 and not (l->>'no_losses')::boolean, 'only losses: profit factor 0';
  assert (l->>'max_drawdown_r')::numeric = 3.00 and (l->>'net_r_final_exit')::numeric = -3.00, 'only losses: 3R down';
  assert (l->>'first_target_rate')::numeric = 0.0 and (l->>'wins_final_exit')::int = 0 and (l->>'losses_final_exit')::int = 3, 'no wins, three losses';
end $$;

-- test: a mixed run, given out of order, is ordered by close time; drawdown is peak to trough of the running total
-- final R in close order: +2, +1, -1, -1, -1, +3, -1  -> running total 2, 3, 2, 1, 0, 3, 2; peak 3, trough 0 -> drawdown 3
-- profit factor 6 / 4 = 1.50; net 2.00; average final 2/7 = 0.29; first target 4 of 7 = 57.1%; average rule R 4/7 = 0.57
do $$
declare m jsonb := results_metrics('[
  {"at":"2026-11-04T10:00:00Z","rule_r":-1,"final_r":-1,"first":false},
  {"at":"2026-11-01T10:00:00Z","rule_r":2,"final_r":2,"first":true},
  {"at":"2026-11-07T10:00:00Z","rule_r":-1,"final_r":-1,"first":false},
  {"at":"2026-11-03T10:00:00Z","rule_r":1,"final_r":-1,"first":true},
  {"at":"2026-11-02T10:00:00Z","rule_r":1,"final_r":1,"first":true},
  {"at":"2026-11-06T10:00:00Z","rule_r":3,"final_r":3,"first":true},
  {"at":"2026-11-05T10:00:00Z","rule_r":-1,"final_r":-1,"first":false}]'::jsonb);
begin
  assert (m->>'n')::int = 7, 'seven trades';
  assert (m->>'max_drawdown_r')::numeric = 3.00, 'drawdown 3R, got ' || (m->>'max_drawdown_r');
  assert (m->>'profit_factor')::numeric = 1.50, 'profit factor 1.5, got ' || (m->>'profit_factor');
  assert (m->>'net_r_final_exit')::numeric = 2.00, 'net 2R';
  assert (m->>'avg_r_final_exit')::numeric = 0.29 and (m->>'avg_r_rule')::numeric = 0.57, 'averages';
  assert (m->>'first_target_rate')::numeric = 57.1, 'first target rate, got ' || (m->>'first_target_rate');
  assert (m->>'date_from')::timestamptz = '2026-11-01T10:00:00Z' and (m->>'date_to')::timestamptz = '2026-11-07T10:00:00Z', 'date range';
  assert (m->>'short_record')::boolean, 'under 30 trades is a short record';
end $$;

-- test: the views read the database: final exit R, counts of cancelled, expired and never entered, per rule, and signal_stats is untouched
do $$
declare u uuid := gen_random_uuid(); a uuid; r record; b jsonb; before_stats jsonb; after_stats jsonb; sid uuid;
begin
  select id into a from assets where asset_class = 'crypto' limit 1;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'res@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into user_markets (user_id, asset_class) values (u, 'crypto') on conflict do nothing;
  -- buy, entry 100, stop 90 (risk 10), targets 110, 120, 130
  insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, highest_tp, result_r, rule) values
    (a, 'buy', '1h', 100, 90, 110, 120, 130, 'stopped', false, now(), now(), now() + interval '1 minute', 0, -1, 'breakout'),
    (a, 'buy', '1h', 100, 90, 110, 120, 130, 'stopped', false, now(), now(), now() + interval '2 minutes', 1, 1, 'breakout'),
    (a, 'buy', '1h', 100, 90, 110, 120, 130, 'tp3_hit', false, now(), now(), now() + interval '3 minutes', 3, 3, 'ema_cross'),
    (a, 'buy', '1h', 100, 90, 110, 120, 130, 'expired', false, now(), now(), now() + interval '4 minutes', 1, 1, 'ema_cross'),
    (a, 'buy', '1h', 100, 90, 110, 120, 130, 'cancelled', false, now(), null, now() + interval '5 minutes', 0, null, 'ema_cross');
  select id into sid from signals where status = 'expired' and entry_price = 100 and stop_loss = 90 order by created_at desc limit 1;
  insert into signal_events (signal_id, kind, price) values (sid, 'expired', 104);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  select jsonb_agg(to_jsonb(s) order by period, asset_class, symbol) into before_stats from signal_stats s;
  select * into r from results_summary where dimension = 'all';
  assert r.n = 4, 'four entered and finished trades, got ' || r.n;
  assert r.first_target_count = 3 and r.first_target_rate = 75.0, 'three of four reached the first target (the expired one had reached target 1 before time ran out)';
  assert r.avg_r_rule = 1.00, 'rule R averages 1.00, got ' || r.avg_r_rule;
  assert r.avg_r_final_exit = 0.35, 'final exit R averages 0.35, got ' || r.avg_r_final_exit;
  assert r.profit_factor = 1.70, 'profit factor 3.4 / 2 = 1.70, got ' || r.profit_factor;
  assert r.max_drawdown_r = 2.00, 'drawdown 2R, got ' || r.max_drawdown_r;
  assert r.cancelled_count = 1 and r.expired_count = 1 and r.never_entered_count = 1, 'counts of cancelled, expired and never entered';
  assert r.short_record, 'four trades is a short record';
  select * into r from results_summary where dimension = 'rule' and key = 'breakout';
  assert r.n = 2 and r.avg_r_final_exit = -1.00 and r.profit_factor = 0.00 and r.max_drawdown_r = 2.00, 'breakout: two trades, both lost at the stop in the end';
  select * into r from results_summary where dimension = 'timeframe' and key = '1h';
  assert r.n = 4, 'the 1h row covers all four';
  assert (select count(*) from results_equity_curve) = 4, 'the curve has one point per trade';
  assert (select cumulative_r_final_exit from results_equity_curve order by n desc limit 1) = 1.40, 'the curve ends at 1.4R';
  assert (select cumulative_r_rule from results_equity_curve order by n desc limit 1) = 4.00, 'and the rule R curve at 4R';
  select jsonb_agg(to_jsonb(s) order by period, asset_class, symbol) into after_stats from signal_stats s;
  assert before_stats = after_stats, 'signal_stats reads the same';
  reset role;
end $$;

-- test: a person with no signals gets one plain empty row, and anonymous users cannot read the views
do $$
declare u uuid := gen_random_uuid(); r record;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'empty@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform public.accept_terms((select value from public.app_flags where key='terms_version'));
  set local role authenticated;
  select * into r from results_summary;
  assert r.dimension = 'all' and r.n = 0 and r.first_target_rate is null and r.short_record, 'one empty row';
  assert (select count(*) from results_summary) = 1, 'and only that row';
  reset role;
  assert not has_table_privilege('anon', 'results_summary', 'SELECT') and not has_table_privilege('anon', 'results_scope', 'SELECT'), 'anonymous users cannot read results';
  assert has_function_privilege('authenticated', 'results_metrics(jsonb)', 'EXECUTE') and not has_function_privilege('anon', 'results_metrics(jsonb)', 'EXECUTE'), 'only signed-in users can run the metric arithmetic (views need it)';
end $$;
