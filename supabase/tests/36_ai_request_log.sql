-- test: the request log counts per day and is closed to the app
do $$
begin
  insert into ai_requests (model, kind, status, ok, ms, rate_limited) values ('m1', 'explanation', 200, true, 900, false), ('m1', 'explanation', 429, false, 300, true), ('m1', 'close', 200, true, 1200, false);
  assert (select requests from ai_requests_per_day where model = 'm1' and kind = 'explanation' and day = (now() at time zone 'UTC')::date) = 2, 'two explanation requests today';
  assert (select rate_limited from ai_requests_per_day where model = 'm1' and kind = 'explanation' and day = (now() at time zone 'UTC')::date) = 1, 'one was refused';
  assert not has_table_privilege('authenticated', 'ai_requests', 'SELECT'), 'signed-in users cannot read the log';
  assert not has_table_privilege('anon', 'ai_requests_per_day', 'SELECT'), 'nor the view';
end $$;
