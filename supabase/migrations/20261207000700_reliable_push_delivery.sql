-- Keep historical duplicate attempts for audit, but retire them from active work.
alter table public.push_deliveries add column historical_duplicate boolean not null default false,
  add column receipt_deadline timestamptz, add column submitted_at timestamptz, add column batch_size integer,
  add column registration_id uuid;
alter table public.push_deliveries drop constraint push_deliveries_status_check,
  add constraint push_deliveries_status_check check (status in
    ('ready','queued','ticket_ok','receipt_pending','delivered','retry_wait','failed','gave_up','unknown'));
with ranked as (
  select id, row_number() over (partition by log_id, token order by
    (status = 'delivered') desc, (ticket_id is not null) desc, created_at, id) as n from public.push_deliveries
)
update public.push_deliveries d set historical_duplicate = true from ranked r where r.id=d.id and r.n>1;
-- Old retry_wait rows do not record whether the original send was accepted.
update public.push_deliveries set status='unknown', error='legacy_outcome_unknown'
where status='retry_wait';
update public.push_deliveries set receipt_deadline=updated_at + interval '24 hours'
where status in ('ticket_ok','receipt_pending');
update public.push_deliveries set error='legacy_provider_error'
where error is not null and error not in ('DeviceNotRegistered','MessageRateExceeded','legacy_outcome_unknown');
create unique index push_delivery_destination on public.push_deliveries(log_id,token) where not historical_duplicate;
create index push_delivery_submitted on public.push_deliveries(submitted_at) where submitted_at is not null;

create function public.submit_ready_pushes() returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare ids uuid[]; locked_registrations uuid[]; messages jsonb; rid bigint; budget integer; total integer := 0;
begin
  -- Serialize the shared project send budget across dispatch and retry workers.
  if not pg_try_advisory_xact_lock(hashtext('doon.expo.send')) then return 0; end if;
  select 600-count(*) into budget from push_deliveries where submitted_at >= clock_timestamp()-interval '1 second';
  -- Also bound queued traffic while the HTTP worker is behind.
  if exists (select from net.http_request_queue q where q.url='https://exp.host/--/api/v2/push/send') then return 0; end if;
  for batch in 1..greatest(1,least(100,coalesce(vet_setting('push_batches_per_run',null)::int,30))) loop
    exit when budget<=0;
    with picked as (
      select id,message from push_deliveries where status in ('ready','retry_wait')
        and (next_retry_at is null or next_retry_at<=now()) and attempts<3
        and not historical_duplicate order by created_at,id limit least(100,budget) for update skip locked
    )
    select array_agg(id order by id) into ids from picked;
    exit when ids is null;
    -- Lock registrations in UUID order through commit. External transport starts after commit;
    -- a subsequent account switch can still precede external delivery (DOON-103).
    select array_agg(id) into locked_registrations from (
      select t.id from push_tokens t join push_deliveries d on d.registration_id=t.id
      where d.id=any(ids) and t.user_id=d.user_id and t.token=d.token
      order by t.id for share of t
    ) locked;
    update push_deliveries d set status='failed',error='registration_changed',updated_at=now()
      where d.id=any(ids) and (not coalesce(d.registration_id=any(locked_registrations),false)
        or exists(select from push_tokens t where t.token=d.token and t.user_id<>d.user_id));
    select array_agg(id order by id),jsonb_agg(message order by id) into ids,messages
      from push_deliveries where id=any(ids) and status in ('ready','retry_wait');
    continue when ids is null;
    rid:=net.http_post(url:='https://exp.host/--/api/v2/push/send',body:=messages,timeout_milliseconds:=10000);
    update push_deliveries d set status='queued',request_id=rid,batch_index=x.ord-1,batch_size=cardinality(ids),attempts=attempts+1,
      updated_at=now(),submitted_at=clock_timestamp(),ticket_id=null,receipt_request_id=null,receipt_deadline=null,next_retry_at=null,error=null
      from unnest(ids) with ordinality x(id,ord) where d.id=x.id;
    total:=total+cardinality(ids); budget:=budget-cardinality(ids);
  end loop;
  return total;
end $$;
revoke all on function public.submit_ready_pushes() from public,anon,authenticated,service_role;

create or replace function public.dispatch_pending_pushes() returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare job record;
begin
  for job in select * from notification_log n where status='pending' or
    (status='skipped' and error='no push token registered' and sent_at>now()-interval '15 minutes'
     and exists(select from push_tokens where user_id=n.user_id))
    order by sent_at,id limit 600 for update skip locked loop
    insert into push_deliveries(log_id,user_id,token,registration_id,message,status,attempts)
      select job.id,job.user_id,t.token,t.id,jsonb_build_object('to',t.token,'sound','alert.wav',
        'channelId',case when job.kind='market_alert' then 'alerts-v2' else 'signals-v2' end,
        'title',coalesce(job.title,'Doon'),'body',coalesce(job.body,''),'data',coalesce(job.data,'{}'::jsonb)), 'ready',0
      from push_tokens t where t.user_id=job.user_id on conflict do nothing;
    if exists(select from push_deliveries where log_id=job.id) then
      update notification_log set status='sent',sent_at=now(),error=null where id=job.id;
    else
      update notification_log set status='skipped',error='no push token registered' where id=job.id;
    end if;
  end loop;
  return submit_ready_pushes();
end $$;

create or replace function public.reconcile_push_deliveries() returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare d record; resp record; payload jsonb; item jsonb; state text; code text; ids uuid[]; tickets jsonb; rid bigint;
  moved integer:=0; n integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('doon.expo.reconcile')) then return 0; end if;
  update push_deliveries set status='unknown',error='receipt_expired',updated_at=now()
    where status in ('ticket_ok','receipt_pending') and (nullif(ticket_id,'') is null or
      (receipt_deadline<=now() and (status='ticket_ok' or not exists
        (select from net._http_response r where r.id=receipt_request_id))));
  get diagnostics moved=row_count;
  for d in select p.*,p.status='queued' as sending from push_deliveries p
    where status in ('queued','receipt_pending') order by id for update loop
    select * into resp from net._http_response where id=case when d.sending then d.request_id else d.receipt_request_id end;
    if not found then
      continue when d.updated_at>now()-interval '3 minutes' or exists(select from net.http_request_queue
        where id=case when d.sending then d.request_id else d.receipt_request_id end);
    end if;
    payload:=null; item:=null; code:=null;
    if resp.status_code=200 then
      begin payload:=resp.content::jsonb; exception when invalid_text_representation then null; end;
    end if;
    if d.sending then
      state:='unknown'; code:='submission_unknown';
      if resp.status_code=429 or resp.status_code between 500 and 599 then
        state:='retry_wait'; code:='http_'||resp.status_code;
      elsif resp.status_code between 400 and 499 then
        state:='failed'; code:='http_'||resp.status_code;
      elsif jsonb_typeof(payload->'data')='array' then
        -- A pg_net request id identifies exactly one immutable batch while queued.
        if jsonb_array_length(payload->'data')=coalesce(d.batch_size,
            (select count(*) from push_deliveries where request_id=d.request_id))
          and not exists (select from jsonb_array_elements(payload->'data') t(value)
            where (value->>'status'='error' or (value->>'status'='ok' and jsonb_typeof(value->'id')='string'
              and btrim(value->>'id')<>'')) is not true) then
          item:=payload->'data'->d.batch_index;
        end if;
      end if;
    else
      state:='ticket_ok'; code:='receipt_unavailable';
      item:=payload->'data'->d.ticket_id;
    end if;
    if item->>'status'='ok' then
      if not d.sending then state:='delivered'; code:=null;
      elsif jsonb_typeof(item->'id')='string' and btrim(item->>'id')<>'' then state:='ticket_ok'; code:=null;
      end if;
    elsif item->>'status'='error' then
      code:=case when item->'details'->>'error' in ('DeviceNotRegistered','MessageTooBig','MessageRateExceeded','InvalidCredentials','MismatchSenderId')
        then item->'details'->>'error' else 'provider_error' end;
      state:=case when code='MessageRateExceeded' then 'retry_wait' else 'failed' end;
    end if;
    if not d.sending and state='ticket_ok' and d.receipt_deadline<=now() then
      state:='unknown'; code:='receipt_expired';
    end if;
    if state='retry_wait' and d.historical_duplicate then state:='gave_up'; end if;
    if state='retry_wait' and d.attempts>=3 then state:='gave_up'; end if;
    update push_deliveries set status=state,error=code,updated_at=now(),
      next_retry_at=case when state='retry_wait' then now()+interval '1 minute'*power(2,d.attempts)*(1+random()/4) end,
      ticket_id=case when d.sending and state='ticket_ok' then item->>'id' else ticket_id end,
      receipt_deadline=case when d.sending and state='ticket_ok' then now()+interval '24 hours' else receipt_deadline end,
      delivered_at=case when state='delivered' then now() else delivered_at end
      where id=d.id and status=d.status and attempts=d.attempts and request_id=d.request_id
        and receipt_request_id is not distinct from d.receipt_request_id;
    if found then
      moved:=moved+1;
      -- Same-row refresh has no authoritative generation. Record the error without revoking credentials.
    end if;
  end loop;
  select array_agg(id order by id),jsonb_agg(ticket_id order by id) into ids,tickets from
    (select id,ticket_id from push_deliveries where status='ticket_ok' and updated_at<=now()-interval '15 minutes'
      order by updated_at,id limit 1000 for update skip locked) due;
  if ids is not null then
    rid:=net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',body:=jsonb_build_object('ids',tickets),timeout_milliseconds:=10000);
    update push_deliveries set status='receipt_pending',receipt_request_id=rid,updated_at=now() where id=any(ids) and status='ticket_ok';
    get diagnostics n=row_count; moved:=moved+n;
  end if;
  return moved+submit_ready_pushes();
end $$;

-- Keep existing view columns for consumers; "delivered" counts successful provider handoffs.
create or replace view public.push_delivery_report as
select l.id as notification_id,l.kind,l.title,l.sent_at,l.status as log_status,count(d.id) as phones,
 count(*) filter(where d.status='delivered') as delivered,
 count(*) filter(where d.status in ('ready','queued','ticket_ok','receipt_pending','retry_wait')) as in_progress,
 count(*) filter(where d.status in ('failed','gave_up')) as failed,string_agg(distinct d.error,'; ') as errors,
 count(*) filter(where d.status in ('ready','queued')) as enqueued,
 count(*) filter(where d.status in ('ticket_ok','receipt_pending')) as expo_accepted,
 count(*) filter(where d.status='delivered') as provider_handoff,
 count(*) filter(where d.status='failed') as permanent_failure,
 count(*) filter(where d.status='unknown') as unknown_outcome,
 count(*) filter(where d.status='gave_up') as retries_exhausted
from public.notification_log l left join (
  -- One outcome per destination. A provider receipt on any attempt proves handoff.
  select distinct on (log_id,token) * from public.push_deliveries
  order by log_id,token,case when status='delivered' then 0
    when status in ('ticket_ok','receipt_pending') then 1
    when status in ('ready','queued','retry_wait') then 2
    when status='unknown' then 3 else 4 end, historical_duplicate,id
) d on d.log_id=l.id group by l.id;
