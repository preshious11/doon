-- Fix check_signal_pipeline: PostgreSQL format() does not support %.1f (C-style float).
-- Use round(x::numeric, 1) to format the hours figure.

create or replace function public.check_signal_pipeline(
  p_hours int default 2
) returns text language plpgsql security definer set search_path = public as $$
declare
  last_published  timestamptz;
  last_vetted     timestamptz;
  hours_since     numeric;
  alert_id        bigint;
begin
  select max(published_at) into last_published
  from signals where not is_sample;

  select max(vetted_at) into last_vetted
  from signal_candidates
  where vetted_at > now() - interval '3 hours'
    and status in ('accepted', 'rejected')
    and vet_notes is not null;

  if last_vetted is null then
    return 'ok: no recent vetting activity';
  end if;

  hours_since := extract(epoch from (now() - coalesce(last_published, now() - make_interval(hours => p_hours + 1)))) / 3600;

  if hours_since >= p_hours then
    alert_id := raise_operator_alert(
      'pipeline-stall',
      format(
        'No signal published for %s hours while candidates are actively being vetted. '
        'Last published: %s. Last vetted: %s.',
        round(hours_since, 1),
        coalesce(to_char(last_published at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC'), 'never'),
        to_char(last_vetted at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
      ),
      'warning',
      interval '4 hours'
    );
    return format('alert raised (id %s): %s hours since last publish', coalesce(alert_id::text, 'dedup'), round(hours_since, 1));
  end if;

  return format('ok: last published %s hours ago', round(hours_since, 1));
end $$;
revoke all on function public.check_signal_pipeline(int) from public, anon, authenticated;
