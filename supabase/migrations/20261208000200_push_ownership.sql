-- The installation capability is distinct from both the Expo token and the binding generation.
create table public.push_installations (
  id uuid primary key default gen_random_uuid(),
  verifier bytea not null,
  generation uuid not null default gen_random_uuid(),
  issued_by uuid references auth.users on delete set null,
  issued_at timestamptz not null default clock_timestamp(),
  previous_generation uuid,
  last_action text
);
create table public.push_challenges (
  id uuid primary key default gen_random_uuid(),
  installation uuid not null references public.push_installations on delete cascade,
  -- An orphan cannot verify. Retain its endpoint hash until pruning so account
  -- deletion cannot reset the endpoint or global enrollment budget.
  owner_id uuid references auth.users on delete set null,
  expected uuid not null,
  endpoint_hash bytea not null,
  platform text not null check (platform in ('android','ios')),
  created_at timestamptz not null default clock_timestamp(),
  deadline timestamptz not null default clock_timestamp()+interval '5 minutes',
  verifier bytea,
  closed boolean not null default false
);
create index push_challenge_time on public.push_challenges(created_at);
alter table public.push_installations enable row level security;
alter table public.push_challenges enable row level security;
revoke all on public.push_installations, public.push_challenges from public,anon,authenticated,service_role;
alter table public.push_tokens add column installation uuid references public.push_installations,
  add column expires_at timestamptz;
-- NULL installation quarantines all existing rows, including ambiguous legacy owners.
drop trigger trg_enforce_push_token_cap on public.push_tokens;
revoke insert,update,delete,truncate,references,trigger on public.push_tokens from public,anon,authenticated;
create unique index push_verified_endpoint on public.push_tokens(token) where installation is not null;
create unique index push_verified_installation on public.push_tokens(installation) where installation is not null;

create function public.new_push_installation() returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare u uuid:=auth.uid(); secret text:=gen_random_uuid()::text||gen_random_uuid()::text; i push_installations;
begin
  if u is null then raise exception 'authentication required'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read committed required'; end if;
  perform pg_advisory_xact_lock(hashtext('doon.expo.send'));
  if (select count(*) from push_installations where issued_by=u and issued_at>now()-interval '1 day')>=10
    then raise exception 'installation limit'; end if;
  insert into push_installations(verifier,issued_by) values(sha256(convert_to(secret,'UTF8')),u) returning * into i;
  return jsonb_build_object('installation',i.id,'capability',secret,'generation',i.generation);
end $$;

-- Binding RPCs and both workers take the send lock before any row locks.
-- Workers can hold delivery and registration locks across batches; ordering a single batch is insufficient.
create function public.lock_push_installation(p_installation uuid,p_capability text)
returns public.push_installations language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i push_installations; digest bytea:=sha256(convert_to(p_capability,'UTF8'));
begin
  if not exists(select from push_installations where id=p_installation and verifier=digest)
    then raise exception 'installation proof rejected'; end if;
  -- Cap and rate checks must see mutations committed while waiting for the lock.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read committed required'; end if;
  perform pg_advisory_xact_lock(hashtext('doon.expo.send'));
  select * into i from push_installations where id=p_installation and verifier=digest for update;
  if not found then raise exception 'installation proof rejected'; end if;
  return i;
end $$;

create function public.begin_push_enrollment(p_installation uuid,p_capability text,p_expected uuid,p_token text,p_platform text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i push_installations:=lock_push_installation(p_installation,p_capability); u uuid:=auth.uid();
  h bytea:=sha256(convert_to(p_token,'UTF8')); c uuid;
begin
  if u is null then raise exception 'authentication required'; end if;
  if i.generation is distinct from p_expected or p_token is null or length(p_token)>255
    or p_platform is null or p_platform not in ('ios','android')
    or p_token !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$' then raise exception 'invalid enrollment'; end if;
  -- Each reservation can dispatch at most once, including on transport failure.
  delete from push_challenges where created_at<now()-interval '1 day';
  select id into c from push_challenges where installation=i.id and owner_id=u and expected=p_expected
    and endpoint_hash=h and platform=p_platform and not closed and deadline>clock_timestamp() order by created_at desc limit 1;
  if found then return c; end if;
  if (select count(*) from push_challenges where (owner_id=u or installation=i.id or endpoint_hash=h)
      and created_at>now()-interval '1 hour')>=6
    or (select count(*) from push_challenges where created_at>now()-interval '1 minute')>=30
    then raise exception 'verification rate limited'; end if;
  update push_challenges set closed=true where installation=i.id and not closed;
  insert into push_challenges(installation,owner_id,expected,endpoint_hash,platform) values(i.id,u,p_expected,h,p_platform) returning id into c;
  return c;
end $$;

-- Service-only. The edge authenticates the caller and supplies a verifier, never the secret.
create function public.reserve_push_challenge(p_id uuid,p_owner uuid,p_token text,p_digest text) returns boolean
language sql security definer set search_path=pg_catalog,public,pg_temp as $$
  with reserved as (update push_challenges set verifier=decode(p_digest,'hex')
    where id=p_id and owner_id=p_owner and endpoint_hash=sha256(convert_to(p_token,'UTF8'))
      and not closed and deadline>clock_timestamp() and verifier is null and p_digest ~ '^[0-9a-f]{64}$'
    returning id) select exists(select from reserved)
$$;

create function public.complete_push_enrollment(p_installation uuid,p_capability text,p_expected uuid,p_id uuid,p_token text,p_proof text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i push_installations:=lock_push_installation(p_installation,p_capability); c push_challenges; u uuid:=auth.uid(); g uuid:=gen_random_uuid();
begin
  if u is null then raise exception 'authentication required'; end if;
  select * into c from push_challenges where id=p_id and installation=i.id and expected=p_expected and owner_id=u
    and endpoint_hash=sha256(convert_to(p_token,'UTF8')) and verifier=sha256(convert_to(p_proof,'UTF8'))
    and deadline>clock_timestamp() and not closed for update;
  if not found or i.generation is distinct from p_expected then raise exception 'verification rejected'; end if;
  if exists(select from push_tokens where token=p_token and installation<>i.id and expires_at>clock_timestamp())
    then raise exception 'installation continuity required'; end if;
  if (select count(*) from push_tokens where user_id=u and installation<>i.id and expires_at>clock_timestamp())>=5
    then raise exception 'device limit'; end if;
  delete from push_tokens where installation=i.id or token=p_token;
  insert into push_tokens(id,installation,user_id,token,device_platform,expires_at)
    values(g,i.id,u,p_token,c.platform,clock_timestamp()+interval '7 days');
  update push_installations set previous_generation=generation,generation=g,last_action=p_id::text where id=i.id;
  update push_challenges set closed=true where installation=i.id and not closed;
  return g;
end $$;

-- Recovery of a lost acknowledgement discloses only the result of the exact operation.
create function public.push_binding_ack(p_installation uuid,p_capability text,p_expected uuid,p_action text) returns uuid
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i push_installations:=lock_push_installation(p_installation,p_capability);
begin
  if i.previous_generation=p_expected and i.last_action=p_action then return i.generation; end if;
  return null;
end $$;

create function public.revoke_push_binding(p_installation uuid,p_capability text,p_expected uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare i push_installations:=lock_push_installation(p_installation,p_capability); g uuid:=gen_random_uuid();
begin
  if i.previous_generation=p_expected and i.last_action='revoke' then return i.generation; end if;
  if i.generation is distinct from p_expected then raise exception 'stale generation'; end if;
  -- Relinquish only the installation and generation proven by this device, even after logout.
  delete from push_tokens where installation=i.id and id=p_expected;
  update push_challenges set closed=true where installation=i.id and not closed;
  update push_installations set previous_generation=generation,generation=g,last_action='revoke' where id=i.id;
  return g;
end $$;

revoke all on function public.lock_push_installation(uuid,text),public.reserve_push_challenge(uuid,uuid,text,text),
  public.new_push_installation(),public.begin_push_enrollment(uuid,text,uuid,text,text),
  public.complete_push_enrollment(uuid,text,uuid,uuid,text,text),public.push_binding_ack(uuid,text,uuid,text),
  public.revoke_push_binding(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_push_challenge(uuid,uuid,text,text) to service_role;
grant execute on function public.new_push_installation(),public.begin_push_enrollment(uuid,text,uuid,text,text),
 public.complete_push_enrollment(uuid,text,uuid,uuid,text,text),public.push_binding_ack(uuid,text,uuid,text),
 public.revoke_push_binding(uuid,text,uuid) to authenticated;
-- Lost-ack recovery and release remain available after session loss. Neither operation can enroll a token.
grant execute on function public.push_binding_ack(uuid,text,uuid,text), public.revoke_push_binding(uuid,text,uuid) to anon;

-- The server-issued binding generation is the registration row UUID already captured by DOON-102.
create or replace function public.submit_ready_pushes() returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare ids uuid[]; locked_registrations uuid[]; expired_ids uuid[]; changed_ids uuid[];
  messages jsonb; rid bigint; budget integer; total integer := 0;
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
    -- Lock the exact generations through commit. Recheck eligibility after any lock wait.
    select array_agg(id) into locked_registrations from (
      select t.id from push_tokens t join push_deliveries d on d.registration_id=t.id
      where d.id=any(ids) and t.user_id=d.user_id and t.token=d.token
        and t.installation is not null
      order by t.id for share of t
    ) locked;
    -- Authorization is the wall-clock check on the locked binding immediately before local enqueue.
    -- The lease can expire after that check, including before pg_net performs external submission.
    with checked as materialized (
      select d.id,d.message,
        case when t.id is null or t.expires_at is null then 'registration_changed'
             when t.expires_at<=clock_timestamp() then 'registration_expired' end as failure
      from push_deliveries d left join push_tokens t on t.id=d.registration_id
        and t.id=any(locked_registrations) and t.user_id=d.user_id and t.token=d.token and t.installation is not null
      where d.id=any(ids)
    )
    select array_agg(id order by id) filter (where failure is null),
      jsonb_agg(message order by id) filter (where failure is null),
      array_agg(id) filter (where failure='registration_expired'),
      array_agg(id) filter (where failure='registration_changed')
      into ids,messages,expired_ids,changed_ids from checked;
    if ids is not null then
      rid:=net.http_post(url:='https://exp.host/--/api/v2/push/send',body:=messages,timeout_milliseconds:=10000);
    end if;
    update push_deliveries set status='failed',
      error=case when id=any(expired_ids) then 'registration_expired' else 'registration_changed' end,
      next_retry_at=null,updated_at=now()
      where id=any(expired_ids) or id=any(changed_ids);
    continue when ids is null;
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
  if not pg_try_advisory_xact_lock(hashtext('doon.expo.send')) then return 0; end if;
  for job in select * from notification_log n where status='pending' or
    (status='skipped' and error='no push token registered' and sent_at>now()-interval '15 minutes'
     and exists(select from push_tokens where user_id=n.user_id and installation is not null and expires_at>clock_timestamp()))
    order by sent_at,id limit 600 for update skip locked loop
    insert into push_deliveries(log_id,user_id,token,registration_id,message,status,attempts)
      select job.id,job.user_id,t.token,t.id,jsonb_build_object('to',t.token,'sound','alert.wav',
        'channelId',case when job.kind='market_alert' then 'alerts-v2' else 'signals-v2' end,
        'title',coalesce(job.title,'Doon'),'body',coalesce(job.body,''),'data',coalesce(job.data,'{}'::jsonb)), 'ready',0
      from push_tokens t where t.user_id=job.user_id and t.installation is not null and t.expires_at>clock_timestamp() on conflict do nothing;
    if exists(select from push_deliveries where log_id=job.id) then
      update notification_log set status='sent',sent_at=now(),error=null where id=job.id;
    else
      update notification_log set status='skipped',error='no push token registered' where id=job.id;
    end if;
  end loop;
  return submit_ready_pushes();
end $$;

-- Keep the DOON-102 reconciler, including its competing-reconciler fast path.
-- Acquire the shared gate before processing any receipts or invoking the invalidation trigger.
do $$
declare definition text;
  guard text := 'if not pg_try_advisory_xact_lock(hashtext(''doon.expo.reconcile'')) then return 0; end if;';
begin
  definition:=pg_get_functiondef('public.reconcile_push_deliveries()'::regprocedure);
  if strpos(definition,guard)=0 then
    raise exception 'DOON-102 reconciliation lock guard is missing';
  end if;
  execute replace(definition,guard,guard||E'\n  perform pg_advisory_xact_lock(hashtext(''doon.expo.send''));');
end $$;

create function public.invalidate_push_generation() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
begin
  delete from push_tokens where id=new.registration_id and installation is not null and user_id=new.user_id and token=new.token;
  return new;
end $$;
revoke all on function public.invalidate_push_generation() from public,anon,authenticated,service_role;
create trigger invalidate_push_generation after update of status on public.push_deliveries
  for each row when (new.status='failed' and new.error='DeviceNotRegistered' and old.status is distinct from new.status)
  execute function public.invalidate_push_generation();
