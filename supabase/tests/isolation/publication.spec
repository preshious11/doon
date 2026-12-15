# Run each permutation on its own fresh clone of the migrated local seed.
# PostgreSQL's isolationtester detects actual blocking before advancing a permutation.
# Inside a disposable, network-disabled PostgreSQL 16 container with TCP disabled,
# a migrated doon_104_seed and no libpq environment overrides, run with bash:
#   set -eu -o pipefail
#   spec=publication.spec; i=0
#   while IFS= read -r p; do
#     db="doon_104_case_$((++i))"; createdb -U postgres -T doon_104_seed "$db"
#     log=$({ grep -v '^permutation ' "$spec"; echo "$p"; } |
#       "$(pg_config --pkglibdir)/pgxs/src/test/isolation/isolationtester" "dbname=$db user=postgres")
#     echo "$log"; if grep -Eq 'ERROR:|FATAL:' <<< "$log"; then exit 1; fi
#     if [[ "$p" == *commit_a* ]]; then grep -q '<waiting' <<< "$log"; fi
#   done < <(grep '^permutation ' "$spec")
setup
{
  do $$
  begin
    if current_database() !~ '^doon_104_case_[0-9]+$' or inet_server_addr() is not null
       or current_setting('listen_addresses') <> '' or exists (select from signal_candidates)
       or exists (select from signals where not is_sample) then
      raise exception 'expected a pristine disposable socket-only test database';
    end if;
  end $$;
  update vetting_settings set value = '2' where key = 'max_publish_delay_fraction';
  update vetting_settings set value = 'true' where key = 'rule_enabled:breakout';
  insert into auth.users(id) values ('00000000-0000-4000-8000-000000000104');
  insert into user_markets(user_id,asset_class) values ('00000000-0000-4000-8000-000000000104','crypto');

  create function fixture(label text, symbol_name text, rule_name text) returns void language plpgsql as $$
  declare asset uuid; t timestamptz := date_trunc('hour',now()) - interval '1 hour';
  begin
    insert into assets(symbol,name,asset_class) values (symbol_name,symbol_name,'crypto') on conflict (symbol) do nothing;
    select id into strict asset from assets where symbol = symbol_name;
    insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
      values (asset,'1h',t,100,101,99,100,'test',true,t + interval '1 hour') on conflict do nothing;
    insert into signal_candidates(asset_id,direction,timeframe,rule,candle_open_time,entry_price,stop_loss,tp1,tp2,tp3,atr,
                                  status,reviewed_by,reviewed_at,vetted_at,source_ref)
      values (asset,'buy','1h',rule_name,t,100,97,103,106,109,2,'accepted','test',now(),now(),label);
  end $$;
  select fixture('first','TEST104-A','ema_cross');

  create function check_records(expected integer) returns void language plpgsql as $$
  declare s signals;
  begin
    assert (select count(*) from signals where not is_sample) = expected;
    assert (select count(*) from signal_candidates where published_signal_id is not null) = expected;
    assert (select count(*) from notification_log where user_id = '00000000-0000-4000-8000-000000000104') = expected;
    for s in select * from signals where not is_sample loop
      assert exists (select from signal_candidates where id = s.candidate_id and published_signal_id = s.id and status = 'accepted' and rejection_reason is null);
      assert (select count(*) from signal_events where signal_id = s.id and kind = 'published') = 1;
      assert (select count(*) from signal_sources ss join sources src on src.id = ss.source_id where signal_id = s.id and src.name = 'Doon rules') = 1;
      assert (select count(*) from notification_log where ref_id = s.id and kind = 'new_signal' and status = 'pending'
              and user_id = '00000000-0000-4000-8000-000000000104') = 1;
    end loop;
  end $$;
  create function check_rejection(reason text) returns void language plpgsql as $$
  begin
    assert (select count(*) from signal_candidates where status = 'rejected'
            and published_signal_id is null and rejection_reason = reason) = 1, reason;
  end $$;
  create function fail_write() returns trigger language plpgsql as $$
  begin
    if tg_table_name = 'signal_candidates' then
      assert exists (select from notification_log where ref_id = new.published_signal_id);
    end if;
    raise exception 'injected publication failure' using errcode = 'ZX104';
  end $$;
}

session a
setup { set plpgsql.check_asserts = on; }
step begin_a { begin; }
step publish { do $$ begin assert publish_approved() = 1; end $$; }
step reject { select reject_candidate((select id from signal_candidates where source_ref='first'),'reviewer','test'); }
step pending { update signal_candidates set status='pending', reviewed_by=null, reviewed_at=null, vetted_at=null; }
step vet { do $$ begin assert vet_pending() = 1; end $$; }
step global_cap { update vetting_settings set value='1' where key='max_active_signals'; }
step class_cap { update vetting_settings set value='1' where key='max_active_per_class_dir'; }
step hour_cap { update vetting_settings set value='1' where key='max_published_per_class_hour'; }
step day_cap { update vetting_settings set value='1' where key='max_published_per_class_day'; }
step commit_a { commit; }
step one { select check_records(1); }
step two { select check_records(2); }
step reviewed { select check_rejection('reviewer: test'); }
step global_full { select check_rejection('not published: the maximum number of active signals is reached'); }
step class_full { select check_rejection('not published: max active signals for crypto buy reached'); }
step hour_full { select check_rejection('not published: max new published signals per hour for crypto reached'); }
step day_full { select check_rejection('not published: daily limit of new crypto signals reached'); }
step asset_full { select check_rejection('not published: an active signal already exists on this asset'); }
step none { select check_records(0); }
step bad_insert { create trigger injected before insert on signals for each row execute function fail_write(); }
step bad_link { create trigger injected before update of published_signal_id on signal_candidates for each row execute function fail_write(); }
step auto_failure {
  do $$ begin
    begin perform vet_pending(); raise exception 'automatic publication unexpectedly returned';
    exception when sqlstate 'ZX104' then null; end;
    perform check_records(0);
    assert (select status='pending' and vetted_at is null and reviewed_at is null
                   and reviewed_by is null and vet_notes is null and published_signal_id is null
            from signal_candidates where source_ref='first');
  end $$;
}
step stock_close {
  -- Exercise the real exchange calendar at fixed session times independently of the test clock.
  alter function market_open_at(text,text,timestamptz) rename to fixture_market_open_at;
  create function market_open_at(p_class text, p_kind text, at timestamptz) returns boolean
  language sql stable as $$
    select fixture_market_open_at(p_class, p_kind, current_setting('doon.test_session_at')::timestamptz)
  $$;
  set doon.test_session_at = '2026-12-14 21:01:00+00';
  update vetting_settings set value = '0.25' where key = 'max_publish_delay_fraction';
  update assets set asset_class='stock' where symbol='TEST104-A';
  update signal_candidates set candle_open_time=now()-interval '61 minutes' where source_ref='first';
  update candles set open_time=c.candle_open_time from signal_candidates c where candles.asset_id=c.asset_id;
  do $$ begin
    assert vet_setting('max_candidate_age_bars', 'stock') = 24;
    assert not market_open_at('stock', null, now());
    assert vet_pending() = 0;
    assert (select status='pending' and vetted_at is null and rejection_reason is null from signal_candidates);
    perform check_records(0);
  end $$;
}
step stock_reopen {
  set doon.test_session_at = '2026-12-15 15:31:00+00';
  -- A new validated bar can restore vetting after reopening. The deferred bar still misses its deadline.
  update signal_candidates set candle_open_time=now()-interval '18 hours 30 minutes' where source_ref='first';
  update candles set open_time=c.candle_open_time, validated_close_at=c.candle_open_time+interval '1 hour'
    from signal_candidates c where candles.asset_id=c.asset_id;
  insert into candles(asset_id,timeframe,open_time,open,high,low,close,source,is_final,validated_close_at)
    select asset_id,'1h',now()-interval '1 hour',100,101,99,100,'fixture',true,now() from signal_candidates;
  insert into latest_prices(asset_id,price,change_24h_pct,fetched_at,is_sample)
    select asset_id,100,0,now(),false from signal_candidates;
  do $$ declare candidate uuid := (select id from signal_candidates); begin
    assert market_open_at('stock', null, now());
    assert vet_candidate(candidate) is null;
    assert vet_pending() = 1;
    perform check_rejection('not published: too late: the candle closed 1050 minutes ago');
    perform check_records(0);
  end $$;
}
step failure {
  do $$ begin
    begin perform publish_approved(); raise exception 'publication unexpectedly returned';
    exception when sqlstate 'ZX104' then null; end;
    perform check_records(0);
    assert (select status='accepted' and rejection_reason is null from signal_candidates);
  end $$;
}
step restore_insert { drop trigger injected on signals; }
step restore_link { drop trigger injected on signal_candidates; }
step fixed_snapshot {
  begin isolation level repeatable read;
  do $$ begin
    begin perform publish_approved(); raise exception 'accepted a stale snapshot';
    exception when sqlstate '25000' then null; end;
  end $$;
  rollback;
}

session b
setup { set plpgsql.check_asserts = on; }
step retry { do $$ begin assert publish_approved() = 0; end $$; }
step retry_vet { do $$ begin assert vet_pending() = 0; end $$; }
step competing_approval {
  do $$ declare candidate uuid := (select id from signal_candidates); begin
    begin perform approve_candidate(candidate,'competing reviewer');
      raise exception 'competing approval succeeded';
    exception when raise_exception then
      if sqlerrm <> format('candidate %s is not waiting for review', candidate) then raise; end if;
    end;
  end $$;
}
step more { do $$ begin assert publish_approved() = 1; end $$; }
step late_review {
  do $$ declare candidate uuid := (select id from signal_candidates); begin
    begin perform reject_candidate(candidate,'reviewer','late');
      raise exception 'late review succeeded';
    exception when raise_exception then
      if sqlerrm <> format('candidate %s cannot be rejected', candidate) then raise; end if;
    end;
    begin perform approve_candidate(candidate,'late reviewer');
      raise exception 'late approval succeeded';
    exception when raise_exception then
      if sqlerrm <> format('candidate %s is not waiting for review', candidate) then raise; end if;
    end;
  end $$;
}
step second { select fixture('second','TEST104-B','breakout'); }
step same_asset {
  select fixture('second','TEST104-A','breakout');
  update signal_candidates set direction='sell',stop_loss=103,tp1=97,tp2=94,tp3=91 where source_ref='second';
}

permutation begin_a publish retry commit_a one
permutation begin_a publish late_review commit_a one
permutation begin_a reject retry commit_a reviewed none
permutation pending begin_a vet retry commit_a one
permutation begin_a publish second more commit_a two
permutation global_cap begin_a publish second retry commit_a global_full one
permutation class_cap begin_a publish second retry commit_a class_full one
permutation hour_cap begin_a publish second retry commit_a hour_full one
permutation day_cap begin_a publish second retry commit_a day_full one
permutation begin_a publish same_asset retry commit_a asset_full one
permutation bad_insert failure restore_insert publish retry one
permutation bad_link failure restore_link publish retry one
permutation fixed_snapshot publish one
permutation pending begin_a vet retry_vet commit_a one
permutation pending begin_a vet competing_approval commit_a one
permutation pending bad_link auto_failure restore_link vet retry one
permutation pending stock_close stock_reopen
