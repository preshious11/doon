-- Run with psql on a fresh socket-only database migrated up to the DOON-102 migration.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'doon_102_upgrade' or current_setting('listen_addresses') <> ''
    or inet_server_addr() is not null or exists(select from notification_log) then
    raise exception 'expected empty disposable upgrade fixture';
  end if;
end $$;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000102');
insert into notification_log(user_id,status,kind) select id,'sent','new_signal' from auth.users;
insert into push_deliveries(log_id,user_id,token,message,request_id,batch_index,ticket_id,
                            receipt_request_id,status,created_at)
select l.id,l.user_id,'ExponentPushToken[synthetic-upgrade]','{}',attempt,0,'ticket-'||attempt,
       attempt+10,state,now()-age
from notification_log l cross join (values
  (1,'failed',interval '2 hours'),(2,'receipt_pending',interval '1 hour'),
  (3,'retry_wait',interval '30 minutes')) v(attempt,state,age);
\ir ../../migrations/20261207000400_reliable_push_delivery.sql
-- Reconciliation was delayed, but the provider response is already available locally.
update push_deliveries set receipt_deadline=now()-interval '1 minute' where receipt_request_id=12;
-- Make any attempted network submission fail the test, including one rolled back later.
create or replace function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',
  headers jsonb default '{}',timeout_milliseconds int default 5000) returns bigint language plpgsql as $$
begin raise exception 'unexpected external submission'; end $$;
insert into net._http_response(id,status_code,content) values (12,200,'{"data":{"ticket-2":{"status":"ok"}}}');
select reconcile_push_deliveries();
do $$ begin
  assert (select count(*) from push_deliveries where not historical_duplicate)=1;
  assert exists(select from push_deliveries where historical_duplicate and ticket_id='ticket-2' and status='delivered');
  assert exists(select from push_deliveries where status='unknown' and error='legacy_outcome_unknown');
  assert (select phones=1 and provider_handoff=1 and failed=0 and unknown_outcome=0 from push_delivery_report);
end $$;
rollback;
