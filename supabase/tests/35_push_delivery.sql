-- test: a successful receipt confirms provider handoff; a rejected push fails without revoking a refreshed registration
do $$
declare u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); l1 uuid; l2 uuid; rid bigint; rrid bigint; n int; s text;
  terms jsonb := jsonb_build_object('terms_version', (select value from app_flags where key = 'terms_version'));
begin
  insert into auth.users (id, email, raw_user_meta_data)
    values (u, 'push-a@example.test', terms), (u2, 'push-b@example.test', terms) on conflict do nothing;
  insert into push_tokens (user_id, token, device_platform) values (u, 'ExponentPushToken[good]', 'android'), (u2, 'ExponentPushToken[dead]', 'android');
  insert into push_installations(id,verifier) select id,sha256(uuid_send(id)) from push_tokens where user_id in (u,u2);
  update push_tokens set installation=id,expires_at=now()+interval '1 hour' where user_id in (u,u2);
  insert into notification_log (user_id, kind, status, title, body, data) values (u, 'new_signal', 'pending', 'BTC · Buy', 'New setup', '{}'::jsonb) returning id into l1;
  insert into notification_log (user_id, kind, status, title, body, data) values (u2, 'new_signal', 'pending', 'ETH · Sell', 'New setup', '{}'::jsonb) returning id into l2;
  assert dispatch_pending_pushes() >= 2, 'two pushes are queued';
  assert (select count(*) from push_deliveries where log_id in (l1, l2) and status = 'queued') = 2, 'each has a delivery row, still only queued';
  assert (select status from notification_log where id = l1) = 'sent', 'handed to the push service';
  select request_id into rid from push_deliveries where log_id = l1;
  -- the push service answers: the first is accepted, the second is refused because the phone is gone
  insert into net._http_response (id, status_code, content, timed_out) values (rid, 200,
    '{"data":[{"status":"ok","id":"TICKET-1"},{"status":"error","message":"gone","details":{"error":"DeviceNotRegistered"}}]}', false);
  update push_tokens set id=gen_random_uuid() where user_id=u2; -- simulate a new server-issued generation
  -- the batch order is the order of messages: find which delivery is which
  update push_deliveries set batch_index = 0 where log_id = l1; update push_deliveries set batch_index = 1 where log_id = l2;
  perform reconcile_push_deliveries();
  assert (select status from push_deliveries where log_id = l1) = 'ticket_ok', 'accepted by the push service is not yet delivered';
  assert (select ticket_id from push_deliveries where log_id = l1) = 'TICKET-1', 'the ticket is stored';
  assert (select status from push_deliveries where log_id = l2) = 'failed', 'a refused push fails';
  assert (select error from push_deliveries where log_id = l2) = 'DeviceNotRegistered', 'with the reason';
  assert exists (select 1 from push_tokens where user_id=u2 and token = 'ExponentPushToken[dead]'), 'an old ticket cannot revoke a refreshed registration';
  -- 15 minutes later the receipt is asked for, then it answers
  update push_deliveries set updated_at = now() - interval '16 minutes' where log_id = l1;
  perform reconcile_push_deliveries();
  assert (select status from push_deliveries where log_id = l1) = 'receipt_pending', 'the receipt has been asked for';
  select receipt_request_id into rrid from push_deliveries where log_id = l1;
  insert into net._http_response (id, status_code, content, timed_out) values (rrid, 200, '{"data":{"TICKET-1":{"status":"ok"}}}', false);
  perform reconcile_push_deliveries();
  assert (select status from push_deliveries where log_id = l1) = 'delivered', 'delivered once the receipt says so';
  assert (select delivered_at is not null from push_deliveries where log_id = l1), 'with the time';

  assert (select delivered from push_delivery_report where notification_id = l1) = 1 and (select failed from push_delivery_report where notification_id = l2) = 1, 'the report shows both';
end $$;

-- test: a rate-limited push is retried, up to three tries, then given up
do $$
declare u uuid := gen_random_uuid(); l uuid; rid bigint;
begin
  insert into auth.users (id, email, raw_user_meta_data)
    values (u, 'push-c@example.test', jsonb_build_object('terms_version', (select value from app_flags where key = 'terms_version')))
    on conflict do nothing;
  insert into push_tokens (user_id, token, device_platform) values (u, 'ExponentPushToken[slow]', 'android');
  insert into push_installations(id,verifier) select id,sha256(uuid_send(id)) from push_tokens where user_id = u;
  update push_tokens set installation=id,expires_at=now()+interval '1 hour' where user_id = u;
  insert into notification_log (user_id, kind, status, title, body, data) values (u, 'new_signal', 'pending', 'SOL · Buy', 'New setup', '{}'::jsonb) returning id into l;
  perform dispatch_pending_pushes();
  for i in 1..3 loop
    select request_id into rid from push_deliveries where log_id = l;
    insert into net._http_response (id, status_code, content, timed_out, error_msg) values (rid, 429, null, false, 'rate limited');
    perform reconcile_push_deliveries();
    if i < 3 then
      assert (select status from push_deliveries where log_id = l) = 'retry_wait', 'waits before try ' || (i + 1);
      update push_deliveries set next_retry_at = now() - interval '1 minute' where log_id = l;
      perform reconcile_push_deliveries();
      assert (select status from push_deliveries where log_id = l) = 'queued' and (select attempts from push_deliveries where log_id = l) = i + 1, 'sent again, try ' || (i + 1);
    end if;
  end loop;
  assert (select status from push_deliveries where log_id = l) = 'gave_up', 'given up after three tries';
  assert (select error from push_deliveries where log_id = l) is not null, 'with the reason';
end $$;

-- test: a notification skipped because no phone was registered is sent when a phone registers within 15 minutes
do $$
declare u uuid := gen_random_uuid(); l uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data)
    values (u, 'push-d@example.test', jsonb_build_object('terms_version', (select value from app_flags where key = 'terms_version')))
    on conflict do nothing;
  insert into notification_log (user_id, kind, status, title, body, data, error) values (u, 'new_signal', 'skipped', 'XRP · Buy', 'New setup', '{}'::jsonb, 'no push token registered') returning id into l;
  perform dispatch_pending_pushes();
  assert (select status from notification_log where id = l) = 'skipped', 'still skipped with no phone';
  insert into push_tokens (user_id, token, device_platform) values (u, 'ExponentPushToken[late]', 'android');
  insert into push_installations(id,verifier) select id,sha256(uuid_send(id)) from push_tokens where user_id = u;
  update push_tokens set installation=id,expires_at=now()+interval '1 hour' where user_id = u;
  perform dispatch_pending_pushes();
  assert (select status from notification_log where id = l) = 'sent', 'sent once a phone is registered';
  assert (select count(*) from push_deliveries where log_id = l) = 1, 'and tracked';
end $$;
