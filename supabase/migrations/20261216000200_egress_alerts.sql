-- Part 7: Smart projected egress alerts at 40 / 60 / 80% of the configured budget.
--
-- Updates check_egress_guard() to:
--   1. Read the monthly budget from app_flags (egress_monthly_budget_gb, default 1.5 GB)
--   2. Source bytes from egress_ledger when it has data; fall back to backup_log
--   3. Compute projected end-of-cycle bytes based on days elapsed
--   4. Alert at 40 / 60 / 80% of the budget (actual) and 80% (projected)

create or replace function public.check_egress_guard() returns void language plpgsql as $$
declare
  v_budget_gb  numeric(6,2);
  v_bytes      bigint;
  v_gb         numeric(6,2);
  v_proj_gb    numeric(6,2);
  v_days_in    int;    -- days elapsed since cycle start (billing resets on the 24th)
  v_days_total int := 30;
  v_cycle_start timestamptz;
  v_pct        int;
  v_proj_pct   int;
begin
  -- Billing cycle starts on the 24th.
  v_cycle_start := case
    when extract(day from now()) >= 24
      then date_trunc('day', now() - ((extract(day from now())::int - 24) || ' days')::interval)
    else date_trunc('day', now() - ((extract(day from now())::int + 6) || ' days')::interval)
  end;
  v_days_in := greatest(1, extract(epoch from now() - v_cycle_start)::int / 86400);

  -- Read monthly budget from app_flags (default 1.5 GB = 1536 MB).
  select coalesce(
    (select value::numeric from app_flags where key = 'egress_monthly_budget_gb' limit 1),
    1.5
  ) into v_budget_gb;

  -- Primary source: egress_ledger (actual wire bytes, all scripts).
  select coalesce(sum(bytes), -1) into v_bytes
  from egress_ledger
  where day >= v_cycle_start::date;

  -- Fall back to backup_log file sizes if egress_ledger has no data yet.
  if v_bytes < 0 then
    select coalesce(sum(data_bytes), 0) into v_bytes
    from backup_log
    where ok and at >= v_cycle_start and data_bytes is not null;
  end if;

  v_gb      := v_bytes::numeric / 1073741824;
  v_pct     := (v_gb / v_budget_gb * 100)::int;

  -- Projected: linear extrapolation to end of 30-day cycle.
  v_proj_gb  := v_gb * v_days_total::numeric / v_days_in;
  v_proj_pct := (v_proj_gb / v_budget_gb * 100)::int;

  -- Actual threshold alerts (fires when cumulative bytes cross the threshold).
  if v_pct >= 80 then
    perform raise_operator_alert(
      'egress_80pct',
      format('Egress this cycle: %.2f GB (%s%% of %.1f GB budget). Days elapsed: %s. Projected: %.2f GB.',
             v_gb, v_pct, v_budget_gb, v_days_in, v_proj_gb),
      'critical', interval '12 hours'
    );
  elsif v_pct >= 60 then
    perform raise_operator_alert(
      'egress_60pct',
      format('Egress this cycle: %.2f GB (%s%% of %.1f GB budget). Days elapsed: %s. Projected: %.2f GB.',
             v_gb, v_pct, v_budget_gb, v_days_in, v_proj_gb),
      'warning', interval '12 hours'
    );
  elsif v_pct >= 40 then
    perform raise_operator_alert(
      'egress_40pct',
      format('Egress this cycle: %.2f GB (%s%% of %.1f GB budget). Days elapsed: %s. Projected: %.2f GB.',
             v_gb, v_pct, v_budget_gb, v_days_in, v_proj_gb),
      'info', interval '24 hours'
    );
  end if;

  -- Projected-overage alert: fires early when on track to exceed the budget.
  if v_proj_pct >= 80 and v_pct < 80 then
    perform raise_operator_alert(
      'egress_projected_high',
      format('Egress on track to reach %.2f GB (%.0f%% of budget) by cycle end. Current: %.2f GB (%s days in).',
             v_proj_gb, v_proj_pct, v_gb, v_days_in),
      'warning', interval '24 hours'
    );
  end if;
end;
$$;

revoke all on function public.check_egress_guard() from public, anon, authenticated;
