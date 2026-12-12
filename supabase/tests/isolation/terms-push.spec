setup {
 do $$ begin assert inet_server_addr() is null and current_setting('listen_addresses')=''; end $$;
 create table captured(id bigint primary key,body jsonb);
 create or replace function net.http_post(url text,body jsonb default jsonb_build_object(),params jsonb default jsonb_build_object(),headers jsonb default jsonb_build_object(),timeout_milliseconds int default 5000)
 returns bigint language sql as $$ insert into captured values(nextval('net.req_seq'),$2) returning id $$;
 insert into auth.users(id,raw_user_meta_data) values(md5('push-race')::uuid,jsonb_build_object('terms_version','2026-11-24'));
 insert into push_tokens(user_id,token,device_platform) values(md5('push-race')::uuid,'ExpoPushToken[race]','ios');
 insert into push_installations(id,generation,verifier) select id,id,sha256(convert_to(id::text,'UTF8')) from push_tokens;
 update push_tokens set installation=id,expires_at=now()+interval '1 hour';
 insert into notification_log(user_id,status,kind) values(md5('push-race')::uuid,'pending','new_signal');
}
session worker
step begin_send { begin; }
step send { do $$ begin assert dispatch_pending_pushes()=1; end $$; }
step commit_send { commit; }
step suppressed { do $$ begin assert dispatch_pending_pushes()=0; assert not exists(select from captured);
 assert exists(select from notification_log where status='skipped' and error='terms_required'); end $$; }
step prior_send { do $$ begin assert (select count(*)=1 from captured); assert exists(select from push_deliveries where status='queued' and attempts=1); end $$; }
session administrator
step begin_activation { begin; }
step activate { select activate_terms('push-race-v2',(select jsonb_agg(jsonb_build_object('kind',kind,'title',title,'updated_label',updated_label,'sections',sections)) from current_legal())); }
step commit_activation { commit; }
permutation begin_send send activate commit_send prior_send
permutation begin_activation activate suppressed commit_activation
