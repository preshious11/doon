-- Fix pass C3: real delivery records for pushes. Before, a push was marked "sent" the moment the request was queued, whatever the push service answered.
-- Now every push to a phone has a row in push_deliveries: queued -> ticket_ok (the push service accepted it) -> delivered (the phone's receipt says so),
-- or failed (rejected; a phone that is no longer registered loses its token) or retry_wait -> queued again (up to 3 tries, then gave_up).
create table if not exists push_deliveries (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references notification_log (id) on delete cascade,
  user_id uuid not null,
  token text not null,
  message jsonb not null,
  request_id bigint,
  batch_index int,
  ticket_id text,
  receipt_request_id bigint,
  status text not null default 'queued' check (status in ('queued', 'ticket_ok', 'receipt_pending', 'delivered', 'retry_wait', 'failed', 'gave_up')),
  error text,
  attempts int not null default 1,
  next_retry_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists push_deliveries_status on push_deliveries (status, updated_at);
create index if not exists push_deliveries_request on push_deliveries (request_id) where request_id is not null;
create index if not exists push_deliveries_receipt on push_deliveries (receipt_request_id) where receipt_request_id is not null;
alter table push_deliveries enable row level security;
revoke all on push_deliveries from public, anon, authenticated;

create or replace function dispatch_pending_pushes() returns integer
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  row_rec record;
  tok record;
  messages jsonb := '[]'::jsonb;
  d_ids uuid[] := '{}'; d_logs uuid[] := '{}'; d_users uuid[] := '{}'; d_tokens text[] := '{}';
  sent_ids uuid[] := '{}';
  skip_ids uuid[] := '{}';
  cnt int := 0;
  rid bigint;
begin
  for row_rec in
    select id, user_id, kind, title, body, data
    from notification_log
    where status = 'pending'
       or (status = 'skipped' and error = 'no push token registered' and sent_at > now() - interval '15 minutes'
           and exists (select 1 from push_tokens pt where pt.user_id = notification_log.user_id))
    order by sent_at
    limit 100
  loop
    if not exists (select 1 from push_tokens pt where pt.user_id = row_rec.user_id) then
      skip_ids := array_append(skip_ids, row_rec.id);
      continue;
    end if;
    for tok in select token from push_tokens where user_id = row_rec.user_id loop
      messages := messages || jsonb_build_object(
        'to', tok.token,
        'sound', 'default',
        'channelId', case when row_rec.kind = 'market_alert' then 'alerts' else 'signals' end,
        'title', coalesce(row_rec.title, 'Doon'),
        'body', coalesce(row_rec.body, ''),
        'data', coalesce(row_rec.data, '{}'::jsonb)
      );
      d_ids := d_ids || gen_random_uuid(); d_logs := d_logs || row_rec.id; d_users := d_users || row_rec.user_id; d_tokens := d_tokens || tok.token;
      cnt := cnt + 1;
    end loop;
    sent_ids := array_append(sent_ids, row_rec.id);
  end loop;

  if array_length(skip_ids, 1) > 0 then
    update notification_log set status = 'skipped', error = 'no push token registered' where id = any(skip_ids);
  end if;

  if cnt > 0 then
    rid := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      body := messages,
      timeout_milliseconds := 10000
    );
    insert into push_deliveries (id, log_id, user_id, token, message, request_id, batch_index)
    select t.id, t.log_id, t.user_id, t.token, messages -> (t.ord::int - 1), rid, t.ord::int - 1
    from unnest(d_ids, d_logs, d_users, d_tokens) with ordinality as t(id, log_id, user_id, token, ord);
    update notification_log set status = 'sent', sent_at = now(), error = null where id = any(sent_ids);
  end if;

  return cnt;
end $$;
revoke all on function dispatch_pending_pushes() from public, anon, authenticated;

-- Reads the push service's answers and moves each delivery along. Runs every minute.
create or replace function reconcile_push_deliveries() returns integer
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  r record; d record; resp record; payload jsonb; tick jsonb; ids jsonb; rid bigint; moved int := 0; msgs jsonb;
  d_ids uuid[];
begin
  -- 1. The answer to a send: one ticket per message, in the order sent.
  for r in select distinct request_id from push_deliveries where status = 'queued' and request_id is not null loop
    select * into resp from net._http_response where id = r.request_id;
    if not found then
      update push_deliveries set status = case when attempts >= 3 then 'gave_up' else 'retry_wait' end, error = 'no answer from the push service',
        next_retry_at = now() + attempts * interval '2 minutes', updated_at = now()
      where request_id = r.request_id and status = 'queued' and created_at < now() - interval '3 minutes' and updated_at < now() - interval '3 minutes';
      continue;
    end if;
    payload := null;
    if resp.status_code = 200 and resp.content is not null then
      begin payload := resp.content::jsonb; exception when others then payload := null; end;
    end if;
    if payload is null or jsonb_typeof(payload -> 'data') <> 'array' then
      update push_deliveries set status = case when attempts >= 3 then 'gave_up' else 'retry_wait' end,
        error = coalesce(resp.error_msg, 'the push service answered ' || coalesce(resp.status_code::text, 'nothing')),
        next_retry_at = now() + attempts * interval '2 minutes', updated_at = now()
      where request_id = r.request_id and status = 'queued';
      moved := moved + 1;
    else
      for d in select id, batch_index, token from push_deliveries where request_id = r.request_id and status = 'queued' loop
        tick := payload -> 'data' -> d.batch_index;
        if tick ->> 'status' = 'ok' then
          update push_deliveries set status = 'ticket_ok', ticket_id = tick ->> 'id', error = null, updated_at = now() where id = d.id;
        else
          update push_deliveries set status = 'failed', error = coalesce(tick -> 'details' ->> 'error', tick ->> 'message', 'rejected by the push service'), updated_at = now() where id = d.id;
          if tick -> 'details' ->> 'error' = 'DeviceNotRegistered' then delete from push_tokens where token = d.token; end if;
        end if;
        moved := moved + 1;
      end loop;
    end if;
  end loop;

  -- 2. Retry what failed to reach the push service (up to three tries).
  select array_agg(id order by created_at), jsonb_agg(message order by created_at) into d_ids, msgs
  from (select id, message, created_at from push_deliveries where status = 'retry_wait' and next_retry_at <= now() order by created_at limit 100) x;
  if d_ids is not null then
    rid := net.http_post(url := 'https://exp.host/--/api/v2/push/send', headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb, body := msgs, timeout_milliseconds := 10000);
    update push_deliveries p set status = 'queued', attempts = p.attempts + 1, request_id = rid, batch_index = t.ord::int - 1, error = null, updated_at = now()
    from unnest(d_ids) with ordinality as t(id, ord) where p.id = t.id;
    moved := moved + array_length(d_ids, 1);
  end if;

  -- 3. Ask for the receipts of accepted pushes, once they have had 15 minutes.
  select jsonb_agg(ticket_id), array_agg(id) into ids, d_ids
  from (select id, ticket_id from push_deliveries where status = 'ticket_ok' and ticket_id is not null and updated_at < now() - interval '15 minutes' order by updated_at limit 300) x;
  if d_ids is not null then
    rid := net.http_post(url := 'https://exp.host/--/api/v2/push/getReceipts', headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb, body := jsonb_build_object('ids', ids), timeout_milliseconds := 10000);
    update push_deliveries set status = 'receipt_pending', receipt_request_id = rid, updated_at = now() where id = any(d_ids);
    moved := moved + array_length(d_ids, 1);
  end if;

  -- 4. The receipts: delivered to the phone, or an error. A receipt that is not there yet is asked for again later; after a day it is given up.
  for r in select distinct receipt_request_id from push_deliveries where status = 'receipt_pending' and receipt_request_id is not null loop
    select * into resp from net._http_response where id = r.receipt_request_id;
    if not found then
      update push_deliveries set status = 'ticket_ok', updated_at = now() where receipt_request_id = r.receipt_request_id and status = 'receipt_pending' and updated_at < now() - interval '5 minutes';
      continue;
    end if;
    payload := null;
    if resp.status_code = 200 and resp.content is not null then
      begin payload := resp.content::jsonb; exception when others then payload := null; end;
    end if;
    for d in select id, ticket_id, token, created_at from push_deliveries where receipt_request_id = r.receipt_request_id and status = 'receipt_pending' loop
      tick := payload -> 'data' -> d.ticket_id;
      if tick is null or jsonb_typeof(tick) <> 'object' then
        update push_deliveries set status = case when d.created_at < now() - interval '24 hours' then 'gave_up' else 'ticket_ok' end,
          error = case when d.created_at < now() - interval '24 hours' then 'no receipt after a day' else error end, updated_at = now() where id = d.id;
      elsif tick ->> 'status' = 'ok' then
        update push_deliveries set status = 'delivered', delivered_at = now(), error = null, updated_at = now() where id = d.id;
      else
        update push_deliveries set status = 'failed', error = coalesce(tick -> 'details' ->> 'error', tick ->> 'message', 'the phone did not receive it'), updated_at = now() where id = d.id;
        if tick -> 'details' ->> 'error' = 'DeviceNotRegistered' then delete from push_tokens where token = d.token; end if;
      end if;
      moved := moved + 1;
    end loop;
  end loop;
  return moved;
end $$;
revoke all on function reconcile_push_deliveries() from public, anon, authenticated;
select cron.schedule('reconcile-push', '* * * * *', $$select reconcile_push_deliveries()$$);

-- The delivery status of every push: one line per notification, with how many phones it went to and what became of each.
create or replace view push_delivery_report as
select l.id as notification_id, l.kind, l.title, l.sent_at, l.status as log_status,
  count(d.id) as phones,
  count(*) filter (where d.status = 'delivered') as delivered,
  count(*) filter (where d.status in ('queued', 'ticket_ok', 'receipt_pending', 'retry_wait')) as in_progress,
  count(*) filter (where d.status in ('failed', 'gave_up')) as failed,
  string_agg(distinct d.error, '; ') filter (where d.error is not null) as errors
from notification_log l left join push_deliveries d on d.log_id = l.id
group by l.id;
revoke all on push_delivery_report from public, anon, authenticated;
