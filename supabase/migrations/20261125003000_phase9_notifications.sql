-- Phase 9: Push notifications queue triggers, daily cap, and Expo Push API dispatcher.

insert into alert_settings (key, value, asset_class, description) values
  ('daily_push_cap', '10', null, 'Maximum push notifications queued per user per UTC day')
on conflict (key, asset_class) do nothing;

alter table notification_log
  drop constraint if exists notification_log_status_check;

alter table notification_log
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists data jsonb,
  add column if not exists error text;

alter table notification_log
  add constraint notification_log_status_check check (status in ('pending', 'sent', 'failed', 'skipped'));

-- Update queue_alert_notifications to respect daily_push_cap and include title/body/data for deep-linking.
create or replace function queue_alert_notifications(p_alert_id uuid, p_classes asset_class[]) returns int
language plpgsql security definer set search_path = public as $$
declare
  al market_alerts;
  sym text;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 10);
  payload jsonb;
  n int := 0;
begin
  select * into al from market_alerts where id = p_alert_id;
  if not found or al.is_internal or al.is_sample then return 0; end if;

  if al.asset_id is not null then
    select symbol into sym from assets where id = al.asset_id;
  end if;

  payload := case
    when al.signal_id is not null then jsonb_build_object('pathname', '/signal/[id]', 'params', jsonb_build_object('id', al.signal_id))
    when al.article_id is not null then jsonb_build_object('pathname', '/news/[id]', 'params', jsonb_build_object('id', al.article_id))
    when sym is not null then jsonb_build_object('pathname', '/asset/[symbol]', 'params', jsonb_build_object('symbol', sym))
    else jsonb_build_object('pathname', '/notifications')
  end;

  insert into notification_log (user_id, kind, ref_id, status, title, body, data)
  select distinct um.user_id, 'market_alert'::notification_kind, p_alert_id, 'pending',
         'Market alert', al.headline, payload
  from user_markets um
  join notification_settings ns on ns.user_id = um.user_id and ns.market_alerts
  where um.asset_class = any(p_classes)
    and (
      select count(*) from notification_log nl
      where nl.user_id = um.user_id
        and nl.status in ('pending', 'sent')
        and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    ) < cap;

  get diagnostics n = row_count;
  return n;
end $$;

-- Trigger on signal_events: queue new_signal or signal_update pushes for users watching the asset.
create or replace function queue_signal_event_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sig signals;
  sym text;
  cap int := coalesce(alert_setting('daily_push_cap')::int, 10);
  nkind notification_kind;
  ntitle text;
  nbody text;
  payload jsonb;
begin
  select * into sig from signals where id = new.signal_id;
  if not found or sig.is_sample then return new; end if;

  select symbol into sym from assets where id = sig.asset_id;
  if new.kind = 'published' then
    nkind := 'new_signal';
    ntitle := 'New signal: ' || sym;
    nbody := upper(sig.direction::text) || ' · ' || sig.timeframe::text || ' setup published.';
  elsif new.kind in ('tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired') then
    nkind := 'signal_update';
    ntitle := case new.kind
      when 'tp1_hit' then sym || ' hit TP1'
      when 'tp2_hit' then sym || ' hit TP2'
      when 'tp3_hit' then sym || ' hit TP3'
      when 'stopped' then sym || ' stopped out'
      else sym || ' expired'
    end;
    nbody := case new.kind
      when 'tp1_hit' then 'Consider moving your stop to entry.'
      when 'tp2_hit' then 'Second target reached.'
      when 'tp3_hit' then 'All targets reached.'
      when 'stopped' then 'Signal closed at stop loss.'
      else 'Signal expired.'
    end;
  else
    return new;
  end if;

  payload := jsonb_build_object('pathname', '/signal/[id]', 'params', jsonb_build_object('id', sig.id));

  insert into notification_log (user_id, kind, ref_id, status, title, body, data)
  select w.user_id, nkind, sig.id, 'pending', ntitle, nbody, payload
  from watchlist_items w
  join notification_settings ns on ns.user_id = w.user_id
  where w.asset_id = sig.asset_id
    and ((nkind = 'new_signal' and ns.new_signals) or (nkind = 'signal_update' and ns.signal_updates))
    and (
      select count(*) from notification_log nl
      where nl.user_id = w.user_id
        and nl.status in ('pending', 'sent')
        and nl.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    ) < cap;

  return new;
end $$;

drop trigger if exists signal_events_notify on signal_events;
create trigger signal_events_notify
  after insert on signal_events
  for each row execute function queue_signal_event_notifications();

-- Dispatch pending pushes via Expo Push API (https://exp.host/--/api/v2/push/send).
create or replace function dispatch_pending_pushes() returns int
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  row_rec record;
  tok record;
  messages jsonb := '[]'::jsonb;
  sent_ids uuid[] := '{}';
  skip_ids uuid[] := '{}';
  cnt int := 0;
begin
  for row_rec in
    select id, user_id, title, body, data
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
end $$;

revoke all on function queue_signal_event_notifications(), dispatch_pending_pushes() from public, anon, authenticated;
select cron.schedule('dispatch-pushes', '* * * * *', $$select dispatch_pending_pushes()$$);
