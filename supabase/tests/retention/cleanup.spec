# Fresh socket-only database clone for each permutation.
setup {
  do $$ begin
    assert current_database() like 'doon110_%' and inet_server_addr() is null
      and current_setting('listen_addresses') = '';
  end $$;
  insert into provider_calls(provider,credits,called_at)
    values ('twelvedata',0,now()-interval '16 days'), ('twelvedata',0,now()-interval '15 days');
  insert into ingest_requests(request_id,provider,timeframe,targets,sent_at,missing_since)
    values (-401,'binance','1h','[]',now()-interval '3 days',now()-interval '1 minute');
  insert into pipeline_requests(request_id,requested_at,answered_at,error_msg)
    values (-421,now()-interval '90 days',now()-interval '60 days','missing_response');
  insert into pipeline_runs(request_id,requested_at,observed_at,outcome,transport)
    values (-421,now()-interval '90 days',now()-interval '60 days','did_not_start','missing_response');
  insert into net._http_response(id,status_code) values (-421,200);
  insert into auth.users(id) values (md5('retention-owner')::uuid);
  create table ownership_fixture(client jsonb, challenge uuid);
  do $$
  declare owner uuid := md5('retention-owner')::uuid; client jsonb; request uuid;
  begin
    perform set_config('request.jwt.claim.sub',owner::text,true);
    client:=new_push_installation();
    request:=begin_push_enrollment((client->>'installation')::uuid,client->>'capability',
      (client->>'generation')::uuid,'ExpoPushToken[retention]','ios');
    insert into ownership_fixture values(client,request);
    insert into push_challenges(installation,owner_id,expected,endpoint_hash,platform,created_at,deadline)
      values ((client->>'installation')::uuid,owner,(client->>'generation')::uuid,
        sha256('old'::bytea),'ios',now()-interval '25 hours',now()-interval '24 hours');
  end $$;
}

session worker
step worker_begin { begin; }
step hold_call { select id from provider_calls order by called_at,id limit 1 for update; }
step hold_ingest {
  select request_id from ingest_requests where request_id=-401 for update;
  insert into net._http_response(id,status_code) values(-401,429);
}
step ingest_response {
  select ingest_candles();
  do $$ begin
    assert (select paused_until > now() from provider_limits where provider='binance');
    assert not exists (select from ingest_requests where request_id=-401 and not done);
  end $$;
}
step reserve {
  do $$ begin
    assert reserve_push_challenge((select challenge from ownership_fixture),
      md5('retention-owner')::uuid,'ExpoPushToken[retention]',encode(sha256('proof'::bytea),'hex'));
  end $$;
}
step complete {
  do $$ declare f ownership_fixture; begin
    select * into f from ownership_fixture;
    perform set_config('request.jwt.claim.sub',md5('retention-owner')::uuid::text,true);
    perform complete_push_enrollment((f.client->>'installation')::uuid,f.client->>'capability',
      (f.client->>'generation')::uuid,f.challenge,'ExpoPushToken[retention]','proof');
  end $$;
}
step revoke_binding {
  do $$ declare f ownership_fixture; generation uuid; begin
    select * into f from ownership_fixture;
    select id into strict generation from push_tokens where token='ExpoPushToken[retention]';
    perform revoke_push_binding((f.client->>'installation')::uuid,f.client->>'capability',generation);
  end $$;
}
step worker_commit { commit; }
step hold_pipeline_run { select id from pipeline_runs where request_id=-421 for update; }
step hold_pipeline_request { select request_id from pipeline_requests where request_id=-421 for update; }
step hold_provider {
  select provider from provider_limits where provider='binance' for update;
}
step foreground_ingest {
  select ingest_candles();
  do $$ begin
    assert exists (select from ingest_requests where request_id=-401 and unknown_at is not null and not done);
  end $$;
}

session cleanup
step cleanup_begin { begin; }
step cleanup_commit { commit; }
step reconcile_while_run_locked {
  set lock_timeout = '200ms';
  do $$ begin
    assert reconcile_pipeline_requests()=1;
    assert exists(select from pipeline_requests where request_id=-421 and status_code=200 and error_msg is null);
    assert exists(select from pipeline_runs where request_id=-421 and transport='missing_response');
  end $$;
}
step reconcile_while_request_locked {
  set lock_timeout = '200ms';
  do $$ begin
    assert reconcile_pipeline_requests()=0;
    assert exists(select from net._http_response where id=-421);
  end $$;
}
step reconcile_pipeline_after_unlock {
  do $$ begin
    perform reconcile_pipeline_requests();
    assert exists(select from pipeline_runs where request_id=-421 and transport='answered' and outcome='did_not_start');
    assert not exists(select from net._http_response where id=-421);
    assert reconcile_pipeline_requests()=0;
  end $$;
}
step prune_both { do $$ begin assert prune_logs()->>'provider_calls'='2'; end $$; }
step skip_call {
  do $$ declare r jsonb:=prune_logs(); begin
    assert r->>'provider_calls'='1' and r->>'outcome'='lock_contention',r::text;
  end $$;
}
step remaining_call { do $$ begin assert prune_logs()->>'provider_calls'='1'; end $$; }
step skip_ingest {
  do $$ declare r jsonb:=doon_retention.prune_ingest(false); begin
    assert r->>'remote_unknown'='0' and r->>'skipped'='1',r::text;
  end $$;
}
step challenge_prune {
  do $$ begin
    assert prune_logs()->>'push_challenges'='1';
    assert exists (select from push_challenges where id=(select challenge from ownership_fixture));
  end $$;
}
step skip_ownership {
  do $$ declare r jsonb:=prune_logs(); begin
    assert r->>'push_challenges'='0' and r->>'outcome'='lock_contention',r::text;
  end $$;
}
step scheduled_cleanup { call doon_retention.run_nightly(); }
step verify_partial {
  do $$ begin
    assert (select outcome='partial' and skipped>0 and counts->>'provider_calls'='2'
      and counts->>'push_challenges'='0' from doon_retention.scheduled_run);
    assert exists (select from push_challenges where created_at<now()-interval '1 day');
  end $$;
}
step verify_resumed {
  do $$ begin
    assert (select outcome='success' and counts->>'push_challenges'='1'
      from doon_retention.scheduled_run);
    assert not exists (select from push_challenges where created_at<now()-interval '1 day');
  end $$;
}
step prepare_gap {
  update ingest_requests set missing_since=null where request_id=-401;
  insert into news_requests(request_id,source_id,sent_at)
    select -411,id,now()-interval '2 hours' from sources where kind='rss' limit 1;
  insert into net.http_request_queue(id,url) values (-401,'test'),(-411,'test');
}
step first_probe {
  do $$ begin
    assert doon_retention.prune_ingest(false)->>'missing_observed'='1';
    assert doon_retention.prune_news()->>'missing_observed'='1';
  end $$;
}
step age_probe {
  update ingest_requests set missing_since=clock_timestamp()-interval '16 seconds' where request_id=-401;
  update news_requests set missing_since=clock_timestamp()-interval '16 seconds' where request_id=-411;
}
step mark_unknown {
  do $$ begin
    assert doon_retention.prune_ingest(false)->>'remote_unknown'='1';
    assert doon_retention.prune_news()->>'remote_unknown'='1';
  end $$;
}
step response_visible {
  do $$ begin
    assert doon_retention.prune_ingest(false)->>'remote_unknown'='0';
    assert doon_retention.prune_news()->>'remote_unknown'='0';
    assert exists (select from ingest_requests where request_id=-401 and not done);
    assert exists (select from news_requests where request_id=-411);
  end $$;
}
step consume_late {
  select ingest_candles();
  select store_news();
  do $$ begin
    assert not exists (select from ingest_requests where request_id=-401 and not done);
    assert not exists (select from news_requests where request_id=-411);
    assert (select paused_until>now() from provider_limits where provider='binance');
    assert (select count(*) from net._http_response where id in (-401,-411))=2;
  end $$;
}

session overlap
step second_cleanup {
  do $$ declare r jsonb:=prune_logs(); begin
    assert r->>'outcome'='lock_contention' and r->>'deleted'='0',r::text;
  end $$;
}
step verify_committed {
  do $$ begin
    assert not exists (select from provider_calls where called_at<now()-interval '14 days');
    assert (select outcome from doon_retention.scheduled_run)='awaiting_first_run';
  end $$;
}
step telemetry_begin { begin; }
step hold_telemetry {
  select singleton from doon_retention.scheduled_run where singleton for update;
}
step need_provider { select reserve_credits('binance',1,1); }
step telemetry_commit { commit; }

session transport
setup { set lock_timeout = '200ms'; }
step dequeue { delete from net.http_request_queue where id in (-401,-411); }
step publish_response {
  insert into net._http_response(id,status_code) values (-401,429),(-411,304);
}

permutation worker_begin hold_call skip_call worker_commit remaining_call
permutation worker_begin hold_ingest skip_ingest worker_commit ingest_response
permutation cleanup_begin prune_both second_cleanup cleanup_commit verify_committed
permutation worker_begin reserve challenge_prune worker_commit complete revoke_binding
permutation reserve worker_begin complete skip_ownership worker_commit challenge_prune revoke_binding
permutation reserve complete worker_begin revoke_binding skip_ownership worker_commit challenge_prune
permutation worker_begin hold_provider telemetry_begin hold_telemetry need_provider foreground_ingest worker_commit telemetry_commit
permutation prepare_gap dequeue first_probe age_probe publish_response response_visible consume_late
permutation prepare_gap dequeue first_probe age_probe cleanup_begin mark_unknown publish_response cleanup_commit response_visible consume_late
permutation reserve worker_begin complete scheduled_cleanup verify_partial worker_commit scheduled_cleanup verify_resumed revoke_binding
permutation worker_begin hold_pipeline_run reconcile_while_run_locked worker_commit reconcile_pipeline_after_unlock
permutation worker_begin hold_pipeline_request reconcile_while_request_locked worker_commit reconcile_pipeline_after_unlock
