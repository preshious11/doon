-- Auto-publish setting and configurable approval gate.
-- When auto_publish is true (default), vetted candidates are automatically promoted to active signals
-- without waiting for manual CLI approval. When auto_publish is false, candidates wait in review_queue
-- for human approval via review.js or approve_candidate().

insert into vetting_settings (key, value, asset_class)
values ('auto_publish', 'true', null)
on conflict (key, asset_class) do update set value = 'true';

create or replace function vet_setting_bool(p_key text, p_class asset_class default null) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select value in ('true', 't', '1', 'yes') from vetting_settings
    where key = p_key and (asset_class = p_class or asset_class is null)
    order by asset_class nulls last limit 1
  ), true);
$$;

create or replace function vet_pending() returns int
language plpgsql security definer set search_path = public as $$
declare
  c record;
  why text;
  passed int := 0;
  auto_pub boolean;
begin
  auto_pub := vet_setting_bool('auto_publish');
  for c in select id from signal_candidates where status = 'pending' and vetted_at is null and rule is not null order by created_at loop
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

grant execute on function ingest_candles(), collect_candidates(), vet_pending(), publish_approved(), track_outcomes() to service_role;

alter table signals drop constraint if exists signals_candidate_id_fkey;
alter table signals add constraint signals_candidate_id_fkey
  foreign key (candidate_id) references signal_candidates(id) on delete set null;

alter table signal_candidates drop constraint if exists signal_candidates_published_signal_id_fkey;
alter table signal_candidates add constraint signal_candidates_published_signal_id_fkey
  foreign key (published_signal_id) references signals(id) on delete set null;
