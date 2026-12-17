begin;
do $$ begin assert inet_server_addr() is null and current_setting('listen_addresses')='' and to_regclass('net.req_seq') is not null; end $$;
create table public.terms_captured(id bigint primary key,url text,body jsonb);
create or replace function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into public.terms_captured values(nextval('net.req_seq'),$1,$2) returning id $$;
insert into auth.users(id,raw_user_meta_data) values(md5('push-accepted')::uuid,'{"terms_version":"2026-11-24"}'),(md5('push-unaccepted')::uuid,'{}');
insert into push_tokens(user_id,token,device_platform) values(md5('push-accepted')::uuid,'ExpoPushToken[accepted]','ios'),(md5('push-unaccepted')::uuid,'ExpoPushToken[unaccepted]','ios');
insert into push_installations(id,generation,verifier) select id,id,sha256(convert_to(id::text,'UTF8')) from push_tokens;
update push_tokens set installation=id,expires_at=now()+interval '1 hour';
insert into notification_log(user_id,status,kind) values(md5('push-accepted')::uuid,'pending','new_signal'),(md5('push-unaccepted')::uuid,'pending','new_signal');
do $$ begin assert dispatch_pending_pushes()=1;
 assert exists(select from notification_log where user_id=md5('push-unaccepted')::uuid and status='skipped' and error='terms_required');
 assert (select count(*)=1 from terms_captured);
end $$;
insert into net._http_response(id,status_code) select request_id,503 from push_deliveries;
select reconcile_push_deliveries();
update push_deliveries set next_retry_at=now()-interval '1 minute' where status='retry_wait';
-- An initial ready delivery and an existing receipt are independently preserved.
insert into notification_log(id,user_id,status,kind) values(md5('ready-log')::uuid,md5('push-accepted')::uuid,'sent','new_signal'),
 (md5('receipt-log')::uuid,md5('push-accepted')::uuid,'sent','new_signal');
insert into push_deliveries(id,log_id,user_id,token,registration_id,message,status,attempts)
 select md5('ready-delivery')::uuid,md5('ready-log')::uuid,user_id,token,id,'{}','ready',0 from push_tokens where user_id=md5('push-accepted')::uuid;
insert into push_deliveries(id,log_id,user_id,token,registration_id,message,status,attempts,ticket_id,request_id,receipt_request_id,receipt_deadline)
 select md5('receipt-delivery')::uuid,md5('receipt-log')::uuid,user_id,token,id,'{}','receipt_pending',1,'synthetic-ticket',-100,-101,now()+interval '1 hour' from push_tokens where user_id=md5('push-accepted')::uuid;
insert into net._http_response(id,status_code,content) values(-101,200,'{"data":{"synthetic-ticket":{"status":"ok"}}}');
select activate_terms('push-v2',(select jsonb_agg(jsonb_build_object('kind',kind,'title',title,'updated_label',updated_label,'sections',sections)) from current_legal()));
insert into notification_log(id,user_id,status,kind) values(md5('stale-log')::uuid,md5('push-accepted')::uuid,'pending','new_signal');
select dispatch_pending_pushes(); select reconcile_push_deliveries();
do $$ begin
 assert (select count(*)=1 from terms_captured where url='https://exp.host/--/api/v2/push/send');
 assert (select status='skipped' and error='terms_required' from notification_log where id=md5('stale-log')::uuid);
 assert (select status='failed' and error='terms_required' and attempts=0 from push_deliveries where id=md5('ready-delivery')::uuid);
 assert exists(select from push_deliveries where status='failed' and error='terms_required' and attempts=1 and request_id>0 and next_retry_at is null);
 assert (select status='delivered' and ticket_id='synthetic-ticket' and request_id=-100 and receipt_request_id=-101 and delivered_at is not null from push_deliveries where id=md5('receipt-delivery')::uuid);
end $$;
select set_config('request.jwt.claim.sub',md5('push-accepted')::uuid::text,true); select accept_terms('push-v2');
select dispatch_pending_pushes(); select reconcile_push_deliveries();
do $$ begin assert (select count(*)=1 from terms_captured where url='https://exp.host/--/api/v2/push/send'); end $$;
rollback;
