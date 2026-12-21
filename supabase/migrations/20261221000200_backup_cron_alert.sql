-- Server-side backup freshness check via pg_cron.
-- Runs every hour; fires raise_operator_alert if no completed backup recorded in
-- backup_log within the last 26 hours. Deduplicates to at most one alert per 23 hours
-- so the operator is not spammed but will be alerted within an hour of the deadline.
-- Works entirely on the server: fires even when the backup PC is off.

create or replace function check_backup_freshness() returns void language plpgsql security definer as $$
declare
  v_last_ok timestamptz;
  v_age_h   numeric;
  v_msg     text;
begin
  select max(at) into v_last_ok from backup_log where ok;

  if v_last_ok is null then
    v_msg := 'No completed backup has ever been recorded in backup_log.';
  else
    v_age_h := extract(epoch from (now() - v_last_ok)) / 3600.0;
    if v_age_h < 26 then
      return; -- backup is fresh; nothing to do
    end if;
    v_msg := format(
      'No completed backup in the last 26 hours. Last ok backup was %s hours ago (%s).',
      round(v_age_h)::text,
      to_char(v_last_ok at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
    );
  end if;

  perform raise_operator_alert(
    'backup_missing_26h',
    v_msg,
    'critical',
    interval '23 hours'
  );
end;
$$;

revoke all on function check_backup_freshness() from public, anon, authenticated;

select cron.schedule(
  'check-backup-freshness',
  '30 * * * *',  -- :30 past every hour; offset from the :00 jobs to avoid thundering-herd
  $$select check_backup_freshness()$$
);
