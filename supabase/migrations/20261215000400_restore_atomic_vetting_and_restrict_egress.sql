-- Keep the publication lock ahead of candidate row locks, including nested auto-publication.
create or replace function public.vet_pending() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c record;
  a assets;
  why text;
  passed int := 0;
  auto_pub boolean;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  auto_pub := vet_setting_bool('auto_publish');
  for c in select id, asset_id from signal_candidates
    where status = 'pending' and vetted_at is null and rule is not null and published_signal_id is null
    order by created_at, id for update
  loop
    select * into a from assets where id = c.asset_id;
    -- Leave closed-market candidates pending. The publish gate still enforces its own deadline.
    if not market_open_at(a.asset_class::text, a.kind, now()) then
      continue;
    end if;

    why := vet_candidate(c.id);
    if why is null then
      if auto_pub then
        update signal_candidates set status = 'accepted', reviewed_by = 'auto_vetter', reviewed_at = now(),
          vetted_at = now(), vet_notes = jsonb_build_object('result', 'passed', 'auto_published', true)
        where id = c.id;
      else
        update signal_candidates set vetted_at = now(), vet_notes = jsonb_build_object('result', 'passed')
        where id = c.id;
      end if;
      passed := passed + 1;
    else
      update signal_candidates set status = 'rejected', rejection_reason = why, vetted_at = now(),
        vet_notes = jsonb_build_object('result', 'rejected', 'reason', why)
      where id = c.id;
    end if;
  end loop;

  if auto_pub and passed > 0 then
    perform publish_approved();
  end if;
  return passed;
end $$;

-- The scheduler and function owner were established together by the original
-- egress migration. Keep invoker rights and the existing job.
create or replace function public.check_egress_guard() returns void
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  v_raw text;
  v_gb numeric(6,2);
begin
  select value into v_raw from public.app_flags where key = 'egress_gb_this_month';
  if v_raw is null then
    return;
  end if;

  begin
    v_gb := v_raw::numeric;
  exception when invalid_text_representation or numeric_value_out_of_range then
    return;
  end;

  -- numeric(6,2) supplies the two decimal places. PostgreSQL format() accepts %s.
  if v_gb >= 4.0 then
    perform public.raise_operator_alert(
      'egress_80pct',
      format('Egress this month: %s GB (at least 80%% of the 5 GB free cap). '
             'Check Supabase Billing Usage, then update app_flags.egress_gb_this_month.', v_gb),
      'critical',
      interval '12 hours'
    );
  elsif v_gb >= 3.0 then
    perform public.raise_operator_alert(
      'egress_60pct',
      format('Egress this month: %s GB (at least 60%% of the 5 GB free cap). '
             'Check Supabase Billing Usage, then update app_flags.egress_gb_this_month.', v_gb),
      'warning',
      interval '12 hours'
    );
  end if;
end $$;

revoke all on function public.check_egress_guard() from public, anon, authenticated, service_role;
