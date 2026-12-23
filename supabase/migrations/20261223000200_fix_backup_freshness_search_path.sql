-- Fix: check_backup_freshness() is a SECURITY DEFINER function without a pinned
-- search_path, failing the invariant checked by 11_security_rls_and_rpcs.sql case 5.
-- Recreate with set search_path = pg_catalog, public, pg_temp (identical body).

create or replace function public.check_backup_freshness()
  returns void
  language plpgsql
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_last_ok timestamptz;
  v_age_h   numeric;
  v_msg     text;
begin
  select max(at) into v_last_ok from public.backup_log where ok;

  if v_last_ok is null then
    v_msg := 'No completed backup has ever been recorded in backup_log.';
  else
    v_age_h := extract(epoch from (now() - v_last_ok)) / 3600.0;
    if v_age_h < 26 then
      return;
    end if;
    v_msg := format(
      'No completed backup in the last 26 hours. Last ok backup was %s hours ago (%s).',
      round(v_age_h)::text,
      to_char(v_last_ok at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
    );
  end if;

  perform public.raise_operator_alert(
    'backup_missing_26h',
    v_msg,
    'critical',
    interval '23 hours'
  );
end $$;

revoke all on function public.check_backup_freshness() from public, anon, authenticated;
