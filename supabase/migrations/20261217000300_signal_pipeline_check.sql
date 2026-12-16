-- Pipeline stall check: raises an operator alert when no signal has been published
-- for more than N hours while at least one candidate has recently passed vetting.
-- The alert fires through dispatch_operator_alerts() (runs every minute) which
-- sends a push to the operator's phone and an email via Resend.
--
-- Default threshold: 2 hours (1 full vetting cycle with margin).
-- Minimum vetting activity window: 3 hours (candidates vetted within this window count).

create or replace function public.check_signal_pipeline(
  p_hours int default 2
) returns text language plpgsql security definer set search_path = public as $$
declare
  last_published  timestamptz;
  last_vetted     timestamptz;
  hours_since     numeric;
  alert_id        bigint;
begin
  -- When was the last real (non-sample) signal published?
  select max(published_at) into last_published
  from signals where not is_sample;

  -- Was there any candidate that passed vetting recently (within 3h)?
  select max(vetted_at) into last_vetted
  from signal_candidates
  where vetted_at > now() - interval '3 hours'
    and status in ('accepted', 'rejected')
    and vet_notes is not null;

  -- No recent vetting activity → pipeline is not running; don't alert.
  if last_vetted is null then
    return 'ok: no recent vetting activity';
  end if;

  -- Candidates are passing vetting — check how long since last publish.
  hours_since := extract(epoch from (now() - coalesce(last_published, now() - make_interval(hours => p_hours + 1)))) / 3600;

  if hours_since >= p_hours then
    alert_id := raise_operator_alert(
      'pipeline-stall',
      format(
        'No signal published for %.1f hours while candidates are actively being vetted. '
        'Last published: %s. Last vetted: %s.',
        hours_since,
        coalesce(to_char(last_published at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC'), 'never'),
        to_char(last_vetted at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
      ),
      'high',
      interval '4 hours'  -- don't repeat more than once every 4 hours
    );
    return format('alert raised (id %s): %.1f hours since last publish', coalesce(alert_id::text, 'dedup'), hours_since);
  end if;

  return format('ok: last published %.1f hours ago', hours_since);
end $$;
revoke all on function public.check_signal_pipeline(int) from public, anon, authenticated;

-- Run every 2 hours.
select cron.schedule(
  'check-signal-pipeline',
  '0 */2 * * *',
  $$select public.check_signal_pipeline(2)$$
);
