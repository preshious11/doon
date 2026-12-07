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
  insert into auth.users(id) select md5('push-test-'||u)::uuid from generate_series(0,20) u;
  insert into push_tokens(user_id,token,device_platform)
    select md5('push-test-'||((i-1)/5))::uuid,'ExponentPushToken[synthetic-'||i||']','ios' from generate_series(1,101) i;
  insert into notification_log(user_id,status,kind) select id,'pending','new_signal' from auth.users;
}
session a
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
session b
step begin_b { begin; }
step commit_b { commit; }
step revoke { delete from push_tokens where id=(select registration_id from push_deliveries where status='retry_wait'); }
step other_dispatch { do $$ begin assert dispatch_pending_pushes()=0; end $$; }
step other_reconcile { do $$ begin assert reconcile_push_deliveries()=0; end $$; }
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
