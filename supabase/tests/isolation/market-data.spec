# Run each permutation against a fresh migrated, socket-only database.
setup
{
  do $$
  begin
    if current_database() !~ '^doon_111_case_[0-9]+$' or inet_server_addr() is not null
       or current_setting('listen_addresses') <> '' then raise exception 'isolated database required'; end if;
  end $$;
  insert into assets(id,symbol,name,asset_class) values
    ('00000000-0000-4000-8000-000000000111','TEST111-QUOTE','DOON-111 quote fixture','crypto'),
    ('00000000-0000-4000-8000-000000000112','TEST111-OUTCOME','DOON-111 outcome fixture','crypto');
  update vetting_settings set value = '2' where key = 'max_publish_delay_fraction';
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values ('00000000-0000-4000-8000-000000000111','1h',date_trunc('hour',now()) - interval '1 hour',100,101,99,100,'fixture',true,date_trunc('hour',now())),
    ('00000000-0000-4000-8000-000000000112','1h',date_trunc('hour',now()) - interval '2 hours',100,101,96,97,'fixture',true,date_trunc('hour',now()) - interval '1 hour');
  insert into signal_candidates(asset_id,direction,timeframe,rule,candle_open_time,entry_price,stop_loss,tp1,tp2,tp3,atr,
    status,reviewed_by,reviewed_at,vetted_at,source_ref)
  values ('00000000-0000-4000-8000-000000000111','buy','1h','ema_cross',date_trunc('hour',now()) - interval '1 hour',100,97,103,106,109,2,
    'accepted','fixture',now(),now(),'concurrent-observation');
  insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,is_sample,published_at)
  values ('00000000-0000-4000-8000-000000000112','buy','1h',100,97,103,106,109,'active',false,
    date_trunc('hour',now()) - interval '2 hours');
  insert into assets(id,symbol,name,asset_class) values
    ('00000000-0000-4000-8000-000000000113','TEST111-EXPIRY','DOON-111 expiry fixture','crypto');
  insert into pipeline_runs(id, outcome, lease_until)
  values ('00000000-0000-4000-8000-000000000114', 'running', now() + interval '1 minute');
  insert into signals(asset_id,direction,timeframe,entry_price,stop_loss,tp1,status,is_sample,published_at,expires_at)
  values ('00000000-0000-4000-8000-000000000113','buy','1h',100,97,103,'active',false,
    date_trunc('hour',now()) - interval '2 hours', date_trunc('hour',now()) - interval '1 hour');
}

session a
step begin_a { begin; }
step hold_pipeline { select id from pipeline_runs where id = '00000000-0000-4000-8000-000000000114' for update; }
step publish_in_pipeline {
  do $$ begin
    assert pipeline_stage('00000000-0000-4000-8000-000000000114', 'publish_approved');
    assert (select stages->'publish_approved'->>'state' = 'success' from pipeline_runs);
  end $$;
}
step fresh_outside_entry { select write_market_quote('00000000-0000-4000-8000-000000000111',104,null,now()-interval '1 minute',now(),'fixture'); }
step fresh_at_entry { select write_market_quote('00000000-0000-4000-8000-000000000111',100,null,now()-interval '1 minute',now(),'fixture'); }
step old_quote { select write_market_quote('00000000-0000-4000-8000-000000000111',104,null,now()-interval '3 hours',now(),'fixture'); }
step outcome_a { select track_outcomes(); }
step delayed_bar {
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
  values ('00000000-0000-4000-8000-000000000113','1h',date_trunc('hour',now()) - interval '2 hours',
    100,102,99,101,'fixture',true,date_trunc('hour',now()) - interval '1 hour');
}
step commit_a { commit; }
step rollback_a { rollback; }

session b
step begin_b { begin; }
step lock_pending { select id from signals where asset_id = '00000000-0000-4000-8000-000000000113' for update; }
step close_pending {
  update signals set status = 'cancelled', closed_at = now()
  where asset_id = '00000000-0000-4000-8000-000000000113';
}
step commit_b { commit; }
step publish { select publish_approved(); }
step old_quote_b { select write_market_quote('00000000-0000-4000-8000-000000000111',90,null,now()-interval '4 hours',now(),'fixture'); }
step outcome_b { select track_outcomes(); }
step fenced_quote {
  do $$ begin
    perform set_config('request.headers', jsonb_build_object('x-doon-run','00000000-0000-4000-8000-000000000114')::text, true);
    assert write_market_quote('00000000-0000-4000-8000-000000000111', 100, null, now()-interval '1 minute', now(), 'fixture');
  end $$;
}

session checks
step monitor_acl
{
  do $$ begin
    assert not has_table_privilege('doon_monitor', 'public.operator_outcome_status', 'SELECT');
    assert not has_table_privilege('authenticated', 'doon_reporting.operator_outcome_status', 'SELECT');
    assert not has_schema_privilege('authenticated', 'doon_reporting', 'USAGE');
  end $$;
  set role doon_monitor;
  do $$ begin
    assert current_user = 'doon_monitor';
    assert (select unresolved_signals >= 0 from doon_reporting.operator_outcome_status);
  end $$;
  reset role;
}
step one_signal
{
  do $$ begin
    assert (select count(*) from signals where asset_id = '00000000-0000-4000-8000-000000000111') = 1;
  end $$;
}
step rejected_by_quote
{
  do $$ begin
    assert (select rejection_reason = 'not published: price has already reached target 1'
      from signal_candidates where source_ref = 'concurrent-observation');
  end $$;
}
step retained_latest
{
  do $$ begin
    assert (select price = 100 and observed_at >= now() - interval '2 minutes'
      from latest_prices where asset_id = '00000000-0000-4000-8000-000000000111');
  end $$;
}
step one_stop
{
  do $$ begin
    assert (select count(*) from signal_events e join signals s on s.id=e.signal_id
      where s.asset_id = '00000000-0000-4000-8000-000000000112' and e.kind = 'stopped') = 1;
  end $$;
}

# The waiting worker must observe the committed settlement, or the absence of
# evidence after rollback. Neither path can issue an extra lifecycle event.
step one_expiry
{
  do $$ begin
    assert (select count(*) from signal_events e join signals s on s.id=e.signal_id
      where s.asset_id = '00000000-0000-4000-8000-000000000113' and e.kind = 'expired') = 1;
  end $$;
}
step still_unresolved
{
  do $$ begin
    assert exists (select 1 from signals
      where asset_id = '00000000-0000-4000-8000-000000000113' and status = 'active' and market_data_pending_reason is not null);
    assert not exists (select 1 from signal_events e join signals s on s.id=e.signal_id
      where s.asset_id = '00000000-0000-4000-8000-000000000113');
  end $$;
}

step terminal_cleanup
{
  do $$ begin
    assert exists (select 1 from signals
      where asset_id = '00000000-0000-4000-8000-000000000113' and status = 'cancelled');
    assert not exists (select 1 from signal_outcome_evidence e join signals s on s.id = e.signal_id
      where s.asset_id = '00000000-0000-4000-8000-000000000113');
    assert not exists (select 1 from signal_events e join signals s on s.id = e.signal_id
      where s.asset_id = '00000000-0000-4000-8000-000000000113');
  end $$;
}
permutation begin_a fresh_outside_entry publish commit_a rejected_by_quote
permutation begin_a fresh_outside_entry publish rollback_a one_signal
permutation begin_a fresh_at_entry old_quote_b commit_a retained_latest
permutation begin_a old_quote publish commit_a one_signal
permutation begin_a outcome_a outcome_b commit_a one_stop
permutation begin_a outcome_a outcome_b rollback_a one_stop


permutation begin_a delayed_bar outcome_a outcome_b commit_a one_expiry
permutation begin_a delayed_bar outcome_a outcome_b rollback_a still_unresolved
permutation outcome_b begin_b lock_pending outcome_a close_pending commit_b terminal_cleanup
permutation begin_a hold_pipeline fenced_quote publish_in_pipeline commit_a one_signal
permutation monitor_acl
