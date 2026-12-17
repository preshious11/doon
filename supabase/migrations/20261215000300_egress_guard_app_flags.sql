-- Replace the egress guard with one driven by a manual app_flags figure.
--
-- How to use:
--   1. Open the Supabase dashboard → Table Editor → app_flags.
--   2. Add or update the row:  key = 'egress_gb_this_month',  value = '<reading from the usage page>'.
--   3. The daily pg_cron job (egress-guard, 09:00 UTC) reads this and raises an operator alert
--      when the figure reaches 60 % (3.0 GB) or 80 % (4.0 GB) of the 5 GB free-plan cap.
--
-- Why no API: Supabase does not expose billing-cycle egress via SQL or the project keys.
-- The Management API requires a personal access token, which is not safe to store in app config.
-- The manual figure is the only practical approach on the free plan.

create or replace function check_egress_guard() returns void language plpgsql as $$
declare
  v_raw  text;
  v_gb   numeric(6,2);
begin
  select value into v_raw from app_flags where key = 'egress_gb_this_month';

  if v_raw is null then
    -- No figure set yet — nothing to check.
    return;
  end if;

  begin
    v_gb := v_raw::numeric;
  exception when others then
    return; -- malformed value; ignore silently
  end;

  if v_gb >= 4.0 then
    perform raise_operator_alert(
      'egress_80pct',
      format(
        'Egress this month: %.2f GB (≥80%% of 5 GB free cap). '
        'Check the Supabase dashboard → Billing → Usage, then update app_flags.egress_gb_this_month. '
        'See Docs/EGRESS_AUDIT.md.',
        v_gb
      ),
      'critical',
      interval '12 hours'
    );
  elsif v_gb >= 3.0 then
    perform raise_operator_alert(
      'egress_60pct',
      format(
        'Egress this month: %.2f GB (≥60%% of 5 GB free cap). '
        'Check the Supabase dashboard → Billing → Usage, then update app_flags.egress_gb_this_month. '
        'See Docs/EGRESS_AUDIT.md.',
        v_gb
      ),
      'warning',
      interval '12 hours'
    );
  end if;
end;
$$;
revoke all on function public.check_egress_guard() from public, anon, authenticated;
