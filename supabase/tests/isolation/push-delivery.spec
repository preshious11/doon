# Run on a fresh, migrated, socket-only disposable database for each permutation.
setup {
  do $$ begin
    if current_database() !~ '^doon_102_case_[0-9]+$' or inet_server_addr() is not null
      or current_setting('listen_addresses') <> '' or exists (select from push_deliveries)
      or exists(select from notification_log) then raise exception 'unsafe test target'; end if;
  end $$;
  -- Capture simulated request payloads to verify actual submission order and rollback.
  create table captured(id bigint primary key,url text,body jsonb);
  create or replace function net.http_post(url text,body jsonb default jsonb_build_object(),params jsonb default jsonb_build_object(),
    headers jsonb default jsonb_build_object(),timeout_milliseconds int default 5000) returns bigint language sql as $$
    insert into captured values(nextval('net.req_seq'),$1,$2) returning id
  $$;
  insert into auth.users(id,raw_user_meta_data) select md5('push-test-'||u)::uuid,jsonb_build_object('terms_version','2026-11-24') from generate_series(0,20) u;
  insert into push_tokens(user_id,token,device_platform)
    select md5('push-test-'||((i-1)/5))::uuid,'ExponentPushToken[synthetic-'||i||']','ios' from generate_series(1,101) i;
  insert into push_installations(id,generation,verifier) select id,id,sha256(convert_to(id::text,'UTF8')) from push_tokens where token like 'ExponentPushToken[synthetic-%';
  update push_tokens set installation=id,expires_at=now()+interval '1 hour' where token like 'ExponentPushToken[synthetic-%';
  insert into notification_log(user_id,status,kind) select id,'pending','new_signal' from auth.users;
}
session a
setup { set application_name='doon_delivery_a'; }
step begin_a { begin; }
step commit_a { commit; }
step abort_a { rollback; }
step dispatch { do $$ begin assert dispatch_pending_pushes()=101; end $$; }
step mapped { do $$ begin
  assert (select count(*) from captured)=2;
  assert (select max(jsonb_array_length(body)) from captured)=100;
  assert (select count(distinct token) from push_deliveries)=101;
  assert (select count(*) from push_deliveries d join captured c on c.id=d.request_id
    where c.body->d.batch_index->>'to'=d.token)=101;
end $$; }
step empty { do $$ begin assert not exists(select from push_deliveries); assert not exists(select from captured); end $$; }
step http { insert into net._http_response(id,status_code,error_msg) select id,case when jsonb_array_length(body)=100 then 400 else 503 end,'sensitive synthetic-token' from captured; }
step reconcile { select reconcile_push_deliveries(); }
step retry_due { update push_deliveries set next_retry_at=now()-interval '1 minute' where status='retry_wait'; }
step late_ticket {
  update net._http_response set status_code=200,
    content=jsonb_build_object('data',jsonb_build_array(jsonb_build_object('status','ok','id','obsolete-ticket')))::text
    where status_code=503;
}
step register_again {
  delete from push_tokens where token=(select token from push_deliveries where status='retry_wait');
  insert into push_tokens(user_id,token,device_platform)
    select user_id,token,'ios' from push_deliveries where status='retry_wait';
}
step revoked { do $$ begin
  assert (select count(*) from push_deliveries where error='registration_changed' and attempts=1)=1;
  assert (select count(*) from captured)=2;
end $$; }
step retried { do $$ begin
  assert (select count(*) from push_deliveries where status='failed' and error='http_400')=100;
  assert (select count(*) from push_deliveries where attempts=2 and status='queued')=1;
  assert (select count(*) from captured)=3;
end $$; }
step lost { update push_deliveries set updated_at=now()-interval '5 minutes';
  insert into net.http_request_queue select max(id),'https://exp.host/--/api/v2/push/send' from captured; }
step uncertain { do $$ begin
  assert (select count(*) from push_deliveries where status='unknown')=100;
  assert (select count(*) from push_deliveries where status='queued')=1;
  assert (select count(*) from captured)=2;
end $$; }
step malformed { insert into net._http_response(id,status_code,content)
  select id,200,jsonb_build_object('data',case when jsonb_array_length(body)=1
    then jsonb_build_array(jsonb_build_object('status','ok')) else jsonb_build_array() end)::text from captured; }
step all_unknown { do $$ begin assert (select count(*) from push_deliveries where status='unknown')=101; end $$; }
step timeout { insert into net._http_response(id,timed_out,error_msg) select id,true,'synthetic-secret' from captured; }
step tickets { insert into net._http_response(id,status_code,content) select request_id,200,
  jsonb_build_object('data',jsonb_agg(jsonb_build_object('status','ok','id',id::text) order by batch_index))::text
  from push_deliveries group by request_id; }
step poll { update push_deliveries set updated_at=now()-interval '16 minutes'; select reconcile_push_deliveries(); }
step partial_receipt { insert into net._http_response(id,status_code,content)
  select receipt_request_id,200,jsonb_build_object('data',jsonb_object_agg(ticket_id,
    case token when 'ExponentPushToken[synthetic-1]' then jsonb_build_object('status','error','details',jsonb_build_object('error','MessageRateExceeded'))
      when 'ExponentPushToken[synthetic-2]' then jsonb_build_object('status','error','message','synthetic-secret','details',jsonb_build_object('error','MessageTooBig'))
      else jsonb_build_object('status','ok') end))::text from push_deliveries where token<>'ExponentPushToken[synthetic-3]' group by receipt_request_id; }
step deadline { update push_deliveries set receipt_deadline=now()-interval '1 second' where status in ('receipt_pending','ticket_ok'); }
step expired { do $$ begin assert (select count(*) from push_deliveries where error='receipt_expired')=101; end $$; }
step mixed { do $$ begin
 assert (select sum(provider_handoff)=98 and sum(permanent_failure)=1 and sum(unknown_outcome)=1 and sum(in_progress)=1 from push_delivery_report);
 assert exists(select from push_delivery_report where phones=5 and provider_handoff=2 and unknown_outcome=1 and permanent_failure=1 and in_progress=1);
 assert (select count(*) from push_deliveries where status='retry_wait' and error='MessageRateExceeded')=1;
 assert not exists(select from push_deliveries where error like '%synthetic%');
end $$; }
step expiry_target {
  delete from notification_log where user_id<>(select user_id from push_tokens where token='ExponentPushToken[synthetic-1]');
  delete from push_tokens where token<>'ExponentPushToken[synthetic-1]';
}
step seed_retry { do $$ begin assert dispatch_pending_pushes()=1; end $$; }
step initial_expiry { do $$ begin assert dispatch_pending_pushes()=0; end $$; }
step retry_expiry { do $$ begin assert reconcile_push_deliveries()=0; end $$; }
step assert_initial_expiry { do $$ begin
  assert (select count(*)=1 from push_deliveries where status='failed' and error='registration_expired' and attempts=0);
  assert not exists(select from captured);
end $$; }
step assert_retry_expiry { do $$ begin
  assert (select count(*)=1 from push_deliveries where status='failed' and error='registration_expired' and attempts=1 and next_retry_at is null);
  assert (select count(*)=1 from captured);
end $$; }
step provider_race_seed {
  delete from notification_log;
  delete from push_tokens where token not in ('ExponentPushToken[synthetic-1]','ExponentPushToken[synthetic-6]',
    'ExponentPushToken[synthetic-11]','ExponentPushToken[synthetic-16]');
  -- Provider errors lock the second dispatch target before the first. One error is for an old generation.
  do $$ declare t push_tokens; log uuid; ord int:=0; begin
    for t in select * from push_tokens order by array_position(
      array['ExponentPushToken[synthetic-6]','ExponentPushToken[synthetic-1]',
        'ExponentPushToken[synthetic-11]','ExponentPushToken[synthetic-16]'],token) loop
      ord:=ord+1;
      insert into notification_log(user_id,status,kind) values(t.user_id,'sent','new_signal') returning id into log;
      insert into push_deliveries(id,log_id,user_id,token,registration_id,message,status,
        request_id,receipt_request_id,ticket_id,receipt_deadline,attempts)
        values(lpad(ord::text,32,'0')::uuid,log,t.user_id,t.token,
          case when ord=3 then gen_random_uuid() else t.id end,jsonb_build_object(),'receipt_pending',
          -1,-2,'race-'||ord,now()+interval '1 hour',1);
    end loop;
  end $$;
  insert into net._http_response(id,status_code,content) select -2,200,
    jsonb_build_object('data',jsonb_object_agg(ticket_id,
      case when ticket_id='race-4' then jsonb_build_object('status','ok')
      else jsonb_build_object('status','error','details',jsonb_build_object('error','DeviceNotRegistered')) end))::text
    from push_deliveries;
}
step new_first {
  insert into notification_log(user_id,status,kind)
    select user_id,'pending','new_signal' from push_tokens where token='ExponentPushToken[synthetic-1]';
}
step new_second {
  insert into notification_log(user_id,status,kind)
    select user_id,'pending','new_signal' from push_tokens where token='ExponentPushToken[synthetic-6]';
}
step send_one { do $$ begin assert dispatch_pending_pushes()=1; end $$; }
step deferred { do $$ begin
  assert dispatch_pending_pushes()=0;
  assert (select count(*)=2 from notification_log where status='pending');
end $$; }
step no_live_targets { do $$ begin
  assert dispatch_pending_pushes()=0;
  assert not exists(select from captured);
end $$; }
step reconcile_waiting { do $$ begin
  assert exists(select from pg_stat_activity where application_name='doon_delivery_b'
    and wait_event='advisory' and pg_backend_pid()=any(pg_blocking_pids(pid)));
end $$; }
step both_sent_once { do $$ begin
  assert dispatch_pending_pushes()=0;
  assert (select count(*)=2 and count(distinct body->0->>'to')=2 from captured);
  assert (select count(*)=2 from push_deliveries where status='queued' and attempts=1);
end $$; }
step receipts_intact { do $$ begin
  assert (select count(*)=3 from push_deliveries where status='failed' and error='DeviceNotRegistered' and receipt_request_id=-2);
  assert exists(select from push_deliveries where ticket_id='race-4' and status='delivered' and delivered_at is not null);
  assert (select array_agg(token order by token) from push_tokens)
    = array['ExponentPushToken[synthetic-11]','ExponentPushToken[synthetic-16]'];
end $$; }
session b
setup { set application_name='doon_delivery_b'; }
step begin_b { begin; }
step commit_b { commit; }
step revoke { do $$ declare d push_deliveries; begin
  select * into strict d from push_deliveries where status='retry_wait';
  perform set_config('request.jwt.claim.sub',d.user_id::text,true);
  perform revoke_push_binding(d.registration_id,d.registration_id::text,d.registration_id);
end $$; }
step other_dispatch { do $$ begin assert dispatch_pending_pushes()=0; end $$; }
step other_reconcile { do $$ begin assert reconcile_push_deliveries()=0; end $$; }
step set_short_lease { update push_tokens set expires_at=clock_timestamp()+interval '4 seconds'; }
step hold_registration { select 1 from push_tokens for update; }
step await_expiry { do $$ declare deadline timestamptz; begin
  select expires_at into strict deadline from push_tokens;
  assert clock_timestamp()<deadline, 'worker must reach the lock before lease expiry';
  assert exists(select from pg_stat_activity where application_name='doon_delivery_a'
    and wait_event_type='Lock' and pg_backend_pid()=any(pg_blocking_pids(pid)));
  -- Leave the tuple unchanged while the worker waits so the test exercises a wall-clock-only change.
  perform pg_sleep_until(deadline);
  assert clock_timestamp()>=deadline;
end $$; }
step reconcile_provider_errors { do $$ begin assert reconcile_push_deliveries()=4; end $$; }
permutation begin_a dispatch other_dispatch commit_a mapped
permutation begin_a dispatch other_dispatch abort_a empty dispatch mapped
permutation dispatch http reconcile retry_due begin_a reconcile other_reconcile commit_a late_ticket reconcile retried
permutation dispatch http reconcile register_again retry_due reconcile revoked
permutation dispatch lost reconcile uncertain
permutation dispatch malformed reconcile all_unknown
permutation dispatch timeout reconcile all_unknown
permutation dispatch tickets reconcile poll deadline reconcile expired
permutation dispatch tickets reconcile poll partial_receipt reconcile deadline reconcile mixed
permutation dispatch http reconcile retry_due begin_b revoke reconcile commit_b revoked
permutation dispatch http reconcile retry_due begin_a reconcile begin_b revoke commit_a commit_b retried
permutation expiry_target set_short_lease begin_b hold_registration initial_expiry await_expiry commit_b assert_initial_expiry
permutation expiry_target seed_retry http reconcile retry_due set_short_lease begin_b hold_registration retry_expiry await_expiry commit_b assert_retry_expiry
permutation provider_race_seed begin_a new_first send_one reconcile_provider_errors reconcile_waiting new_second send_one commit_a receipts_intact both_sent_once
permutation provider_race_seed new_first new_second begin_b reconcile_provider_errors deferred commit_b receipts_intact no_live_targets
