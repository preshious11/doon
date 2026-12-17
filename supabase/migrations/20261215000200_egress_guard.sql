-- Egress guard: track backup dump sizes and alert when the billing-cycle total
-- approaches the 5 GB free-plan cap.

-- 1. Add dump size to backup_log so the guard can sum it.
alter table backup_log add column if not exists data_bytes bigint;

-- 2. Function: sum backup egress since the first of the current month and raise
--    operator alerts at 60 % (3.0 GB) and 80 % (4.0 GB) of 5 GB.
create or replace function check_egress_guard() returns void language plpgsql as $$
declare
  v_bytes   bigint;
  v_gb      numeric(6,2);
  v_cycle   timestamptz := date_trunc('month', now());
begin
  select coalesce(sum(data_bytes), 0) into v_bytes
  from backup_log
  where ok and at >= v_cycle and data_bytes is not null;

  v_gb := v_bytes::numeric / 1073741824;

  if v_gb >= 4.0 then
    perform raise_operator_alert(
      'egress_80pct',
      format('Backup egress this billing cycle: %.2f GB (≥80%% of 5 GB free cap). Review Docs/EGRESS_AUDIT.md.', v_gb),
      'critical',
      interval '12 hours'
    );
  elsif v_gb >= 3.0 then
    perform raise_operator_alert(
      'egress_60pct',
      format('Backup egress this billing cycle: %.2f GB (≥60%% of 5 GB free cap). Review Docs/EGRESS_AUDIT.md.', v_gb),
      'warning',
      interval '12 hours'
    );
  end if;
end;
$$;

revoke all on function public.check_egress_guard() from public, anon, authenticated;

-- 3. Daily job at 09:00 UTC (after the daily backup + check run).
select cron.schedule('egress-guard', '0 9 * * *', 'select check_egress_guard()');
