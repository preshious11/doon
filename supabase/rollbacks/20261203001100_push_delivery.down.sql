-- Restores the old dispatch_pending_pushes() (marks "sent" when queued) and removes the delivery records.
select cron.unschedule('reconcile-push');
drop view if exists push_delivery_report;
drop function if exists reconcile_push_deliveries();
create or replace function public.dispatch_pending_pushes()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'net'
AS $function$
declare
  row_rec record;
  tok record;
  messages jsonb := '[]'::jsonb;
  sent_ids uuid[] := '{}';
  skip_ids uuid[] := '{}';
  cnt int := 0;
begin
  for row_rec in
    select id, user_id, kind, title, body, data
    from notification_log
    where status = 'pending'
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
      cnt := cnt + 1;
    end loop;
    sent_ids := array_append(sent_ids, row_rec.id);
  end loop;

  if array_length(skip_ids, 1) > 0 then
    update notification_log set status = 'skipped', error = 'no push token registered' where id = any(skip_ids);
  end if;

  if cnt > 0 then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      body := messages,
      timeout_milliseconds := 10000
    );
    update notification_log set status = 'sent', sent_at = now() where id = any(sent_ids);
  end if;

  return cnt;
end $function$
;
drop table if exists push_deliveries;
