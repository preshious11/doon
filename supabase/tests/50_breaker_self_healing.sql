-- test: a one-minute burst of job startup timeouts does not trip the breaker; startup timeouts over several minutes do
do $$
declare i int;
begin
  delete from cron.job_run_details where status = 'failed' and start_time > now() - interval '15 minutes';
  update app_flags set value = '' where key = 'maintenance_until';
  for i in 1 .. 11 loop
    insert into cron.job_run_details (jobid, runid, status, return_message, start_time) values (0, -1000 - i, 'failed', 'job startup timeout', date_trunc('minute', now()) - interval '2 minutes');
  end loop;
  assert circuit_reason() is null, 'one busy minute is not a reason to trip';
  for i in 1 .. 4 loop
    insert into cron.job_run_details (jobid, runid, status, return_message, start_time) values (0, -1100 - i, 'failed', 'job startup timeout', date_trunc('minute', now()) - make_interval(mins => 3 + i));
  end loop;
  assert circuit_reason() like '%could not start in 5 different minutes%', 'startup timeouts in five different minutes trip it';
  delete from cron.job_run_details where runid < -999;
end $$;

-- test: real job failures trip it, except while a database update is being applied
do $$
declare i int;
begin
  for i in 1 .. 6 loop
    insert into cron.job_run_details (jobid, runid, status, return_message, start_time) values (0, -1200 - i, 'failed', 'ERROR: something broke', now() - interval '1 minute');
  end loop;
  assert circuit_reason() like '6 scheduled database jobs failed%', 'real failures trip it';
  update app_flags set value = (now() + interval '30 minutes')::text where key = 'maintenance_until';
  assert circuit_reason() is null, 'not during a database update';
  update app_flags set value = '' where key = 'maintenance_until';
  delete from cron.job_run_details where runid < -999;
end $$;

-- test: the breaker turns itself back on once a self-clearing cause has been gone long enough, at most three times a day
do $$
begin
  delete from circuit_events;
  update app_flags set value = 'true' where key = 'circuit_breaker_tripped';
  insert into circuit_events (at, reason) values (now() - interval '5 minutes', '11 scheduled database jobs failed in 15 minutes');
  assert circuit_auto_recover() is null, 'waits 15 minutes';
  update circuit_events set at = now() - interval '20 minutes';
  assert circuit_auto_recover() = 'turned back on', 'turns back on once the cause is gone';
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'false', 'publishing is back on';

  update app_flags set value = 'true' where key = 'circuit_breaker_tripped';
  insert into circuit_events (at, reason) values (now() - interval '18 minutes', '7 assets jumped more than 20 percent in one candle');
  assert circuit_auto_recover() is null, 'price jumps wait for the owner';

  insert into circuit_events (at, reason) values (now() - interval '17 minutes', 'the pipeline failed or timed out 6 times in a row'),
    (now() - interval '3 hours', 'turned back on automatically: x has cleared'), (now() - interval '2 hours', 'turned back on automatically: y has cleared');
  assert circuit_auto_recover() is null, 'stops after three automatic resets in a day';
  assert (select value from app_flags where key = 'circuit_breaker_tripped') = 'true', 'stays stopped';

  delete from circuit_events;
  update app_flags set value = 'false' where key = 'circuit_breaker_tripped';
end $$;
