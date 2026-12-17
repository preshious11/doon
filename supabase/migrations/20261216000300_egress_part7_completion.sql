-- Part 7 completion: dashboard reminders, staleness warning, automatic low-data mode.
--
-- What this adds on top of 20261216000200_egress_alerts.sql:
--   1. check_egress_guard() sets low_data_mode = 'true' in app_flags when >= 80%.
--   2. check_egress_guard() raises an alert when egress_dashboard_reported_at is > 7 days old.
--   3. pg_cron jobs on the 1st, 8th, 15th and 22nd remind the operator to enter the
--      Supabase dashboard egress figure into app_flags (key = 'egress_dashboard_bytes',
--      key = 'egress_dashboard_reported_at').

-- Seed the two operator-entry keys so check_egress_guard() can read them safely.
insert into app_flags (key, value) values
  ('egress_dashboard_bytes',       '0'),
  ('egress_dashboard_reported_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
on conflict (key) do nothing;

create or replace function public.check_egress_guard() returns void language plpgsql as $$
declare
  v_budget_gb  numeric(6,2);
  v_bytes      bigint;
  v_gb         numeric(6,2);
  v_proj_gb    numeric(6,2);
  v_days_in    int;
  v_days_total int := 30;
  v_cycle_start timestamptz;
  v_pct        int;
  v_proj_pct   int;
  v_reported_at timestamptz;
  v_days_stale  int;
begin
  -- Billing cycle starts on the 24th.
  v_cycle_start := case
    when extract(day from now()) >= 24
      then date_trunc('day', now() - ((extract(day from now())::int - 24) || ' days')::interval)
    else date_trunc('day', now() - ((extract(day from now())::int + 6) || ' days')::interval)
  end;
  v_days_in := greatest(1, extract(epoch from now() - v_cycle_start)::int / 86400);

  -- Read monthly budget from app_flags (default 1.5 GB).
  select coalesce(
    (select value::numeric from app_flags where key = 'egress_monthly_budget_gb' limit 1),
    1.5
  ) into v_budget_gb;

  -- Primary source: egress_ledger.
  select coalesce(sum(bytes), -1) into v_bytes
  from egress_ledger
  where day >= v_cycle_start::date;

  -- Fall back to backup_log if egress_ledger has no data yet.
  if v_bytes < 0 then
    select coalesce(sum(data_bytes), 0) into v_bytes
    from backup_log
    where ok and at >= v_cycle_start and data_bytes is not null;
  end if;

  v_gb      := v_bytes::numeric / 1073741824;
  v_pct     := (v_gb / v_budget_gb * 100)::int;

  v_proj_gb  := v_gb * v_days_total::numeric / v_days_in;
  v_proj_pct := (v_proj_gb / v_budget_gb * 100)::int;

  -- Actual threshold alerts.
  if v_pct >= 80 then
    perform raise_operator_alert(
      'egress_80pct',
      format('Egress this cycle: %s GB (%s%% of %s GB budget). Days elapsed: %s. Projected: %s GB.',
             round(v_gb, 2), v_pct, round(v_budget_gb, 1), v_days_in, round(v_proj_gb, 2)),
      'critical', interval '12 hours'
    );
    -- Automatic low-data mode: signal the app to reduce API calls.
    update app_flags set value = 'true' where key = 'low_data_mode';
  elsif v_pct >= 60 then
    perform raise_operator_alert(
      'egress_60pct',
      format('Egress this cycle: %s GB (%s%% of %s GB budget). Days elapsed: %s. Projected: %s GB.',
             round(v_gb, 2), v_pct, round(v_budget_gb, 1), v_days_in, round(v_proj_gb, 2)),
      'warning', interval '12 hours'
    );
  elsif v_pct >= 40 then
    perform raise_operator_alert(
      'egress_40pct',
      format('Egress this cycle: %s GB (%s%% of %s GB budget). Days elapsed: %s. Projected: %s GB.',
             round(v_gb, 2), v_pct, round(v_budget_gb, 1), v_days_in, round(v_proj_gb, 2)),
      'info', interval '24 hours'
    );
  end if;

  -- Projected-overage alert.
  if v_proj_pct >= 80 and v_pct < 80 then
    perform raise_operator_alert(
      'egress_projected_high',
      format('Egress on track to reach %s GB (%s%% of budget) by cycle end. Current: %s GB (%s days in).',
             round(v_proj_gb, 2), v_proj_pct, round(v_gb, 2), v_days_in),
      'warning', interval '24 hours'
    );
  end if;

  -- Dashboard staleness warning: alert if the operator has not entered the Supabase
  -- dashboard figure for more than 7 days. The operator enters it manually via:
  --   UPDATE app_flags SET value = '<bytes>' WHERE key = 'egress_dashboard_bytes';
  --   UPDATE app_flags SET value = now()::text WHERE key = 'egress_dashboard_reported_at';
  select (value::timestamptz) into v_reported_at
  from app_flags where key = 'egress_dashboard_reported_at' limit 1;

  if v_reported_at is not null then
    v_days_stale := extract(epoch from now() - v_reported_at)::int / 86400;
    if v_days_stale > 7 then
      perform raise_operator_alert(
        'egress_dashboard_stale',
        format('Supabase dashboard egress figure is %s days old. '
               'Update egress_dashboard_bytes and egress_dashboard_reported_at in app_flags.', v_days_stale),
        'warning', interval '24 hours'
      );
    end if;
  end if;
end;
$$;

revoke all on function public.check_egress_guard() from public, anon, authenticated;

-- Monthly reminders to enter the Supabase dashboard egress figure.
-- Fires at 10:00 UTC on the 1st, 8th, 15th and 22nd of each month.
select cron.schedule(
  'egress-dashboard-reminder-1',  '0 10 1  * *',
  $$select raise_operator_alert('egress_reminder',
    'Monthly reminder: open the Supabase dashboard and update egress_dashboard_bytes and egress_dashboard_reported_at in app_flags.',
    'info', interval '23 hours')$$
);
select cron.schedule(
  'egress-dashboard-reminder-8',  '0 10 8  * *',
  $$select raise_operator_alert('egress_reminder',
    'Monthly reminder: open the Supabase dashboard and update egress_dashboard_bytes and egress_dashboard_reported_at in app_flags.',
    'info', interval '23 hours')$$
);
select cron.schedule(
  'egress-dashboard-reminder-15', '0 10 15 * *',
  $$select raise_operator_alert('egress_reminder',
    'Monthly reminder: open the Supabase dashboard and update egress_dashboard_bytes and egress_dashboard_reported_at in app_flags.',
    'info', interval '23 hours')$$
);
select cron.schedule(
  'egress-dashboard-reminder-22', '0 10 22 * *',
  $$select raise_operator_alert('egress_reminder',
    'Monthly reminder: open the Supabase dashboard and update egress_dashboard_bytes and egress_dashboard_reported_at in app_flags.',
    'info', interval '23 hours')$$
);
