-- Release pass 3.1 / 3.3: push at 10,000 users.
-- Found by load test on 10,000 users with 50 notifications each: notification_log had no index but its primary key, so queueing one new signal
-- for everyone (a per-user count of today's notifications) timed out, and the sender handed 100 notifications to the push service per minute,
-- so one signal for 10,000 users would have taken 100 minutes to reach them.
create index if not exists notification_log_user_sent on notification_log (user_id, sent_at desc);
create index if not exists notification_log_ref_user on notification_log (ref_id, user_id);
create index if not exists notification_log_pending on notification_log (sent_at) where status = 'pending';
create index if not exists push_deliveries_status on push_deliveries (status, updated_at);
create index if not exists push_deliveries_request on push_deliveries (request_id) where status = 'queued';

insert into vetting_settings (key, value, asset_class) select 'push_batches_per_run', '30', null
where not exists (select 1 from vetting_settings where key = 'push_batches_per_run' and asset_class is null);

-- Same function as before, but one run sends up to push_batches_per_run requests of 100 messages (the push service's own limit per request).
create or replace function dispatch_pending_pushes() returns integer
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  row_rec record;
  tok record;
  messages jsonb;
  d_ids uuid[]; d_logs uuid[]; d_users uuid[]; d_tokens text[];
  sent_ids uuid[];
  skip_ids uuid[];
  cnt int; total int := 0; picked int;
  rid bigint;
  max_batches int := greatest(1, least(100, coalesce(vet_setting('push_batches_per_run', null)::int, 30)));
  b int;
begin
  for b in 1 .. max_batches loop
    messages := '[]'::jsonb; d_ids := '{}'; d_logs := '{}'; d_users := '{}'; d_tokens := '{}'; sent_ids := '{}'; skip_ids := '{}'; cnt := 0; picked := 0;
    for row_rec in
      select id, user_id, kind, title, body, data
      from notification_log
      where status = 'pending'
         or (status = 'skipped' and error = 'no push token registered' and sent_at > now() - interval '15 minutes'
             and exists (select 1 from push_tokens pt where pt.user_id = notification_log.user_id))
      order by sent_at
      limit 100
    loop
      picked := picked + 1;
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
    exit when picked = 0;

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
      total := total + cnt;
    end if;
  end loop;
  return total;
end $$;
revoke all on function dispatch_pending_pushes() from public, anon, authenticated;

-- Receipts are asked for up to 1,000 ids per request (the push service's limit), not 300.
do $$
declare def text;
begin
  select pg_get_functiondef('public.reconcile_push_deliveries()'::regprocedure) into def;
  if def like '%order by updated_at limit 300%' then
    execute replace(def, 'order by updated_at limit 300', 'order by updated_at limit 1000');
  end if;
end $$;
