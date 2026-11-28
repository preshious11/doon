-- Rolls back 20261128001800_signal_explanations.sql. Puts vet_pending() and publish_approved() back as they were, brings back the
-- approval functions and the close-text trigger of migration 1400, and removes the facts, the explanation columns, the rule notes and the
-- new prompts. Written texts, facts and retry state recorded since are discarded; the earlier discarded close texts cannot be restored.
drop trigger if exists signals_init_explanation on signals;
drop trigger if exists signal_candidates_mirror on signal_candidates;
drop trigger if exists signal_candidates_facts on signal_candidates;
drop function if exists init_signal_explanation();
drop function if exists mirror_explanation_to_signal();
drop function if exists set_candidate_facts();
drop function if exists build_candidate_facts(signal_candidates);
drop function if exists refresh_candidate_facts(uuid);
drop function if exists close_out_explanations();
drop function if exists edit_explanation(text, uuid, text, text);
drop function if exists regenerate_explanation(text, uuid);
drop function if exists active_rule_explainer(text);
drop table if exists rule_explainers;
delete from ai_prompts where (key = 'signal_text' and version = 2) or key = 'close_text';
update ai_prompts set is_active = true where key = 'signal_text' and version = 1;
delete from app_copy where key like 'facts.%' or key like 'closed.line.%';

CREATE OR REPLACE FUNCTION public.vet_pending()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c record;
  why text;
  passed int := 0;
  auto_pub boolean;
begin
  auto_pub := vet_setting_bool('auto_publish');
  for c in select id from signal_candidates where status = 'pending' and vetted_at is null and rule is not null and (ai_status <> 'pending' or created_at < now() - interval '10 minutes') order by created_at loop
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
end $function$
;
CREATE OR REPLACE FUNCTION public.publish_approved()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
  class_dir_n int; class_hour_n int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for c in select * from signal_candidates where status = 'accepted' and published_signal_id is null order by reviewed_at loop
    select * into a from assets where id = c.asset_id;
    why := null;
    if now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) then
      why := 'approved too late: the setup is out of date';
    elsif a.is_stale then why := 'asset data is stale';
    elsif exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
      why := 'an active signal already exists on this asset';
    else
      select count(*) into class_dir_n from signals s join assets sa on sa.id = s.asset_id
      where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
        and sa.asset_class = a.asset_class and s.direction = c.direction;
      if class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
        why := 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached';
      else
        select count(*) into class_hour_n from signals s join assets sa on sa.id = s.asset_id
        where not s.is_sample and sa.asset_class = a.asset_class and s.published_at >= date_trunc('hour', now());
        if class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
          why := 'max new published signals per hour for ' || a.asset_class || ' reached';
        end if;
      end if;
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    begin
      insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner, reason_version,
                           status, is_sample, candidate_id, rule, published_at, expires_at)
      values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
              round(abs(c.tp2 - c.entry_price) / risk, 2), coalesce(nullif(case when c.ai_approved_at is not null then c.ai_text end, ''), c.rationale), c.rationale_beginner,
              case when c.ai_approved_at is not null and nullif(c.ai_text, '') is not null then c.ai_version end,
              'active', false, c.id, c.rule, now(),
              now() + tf_interval(c.timeframe) * vet_setting('signal_lifetime_bars', a.asset_class))
      returning id into sid;
    exception when others then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || sqlerrm where id = c.id;
      continue;
    end;
    insert into signal_events (signal_id, kind, price, note) values (sid, 'published', c.entry_price, 'Approved by ' || coalesce(c.reviewed_by, 'a reviewer'));
    insert into signal_sources (signal_id, source_id) values (sid, src) on conflict do nothing;
    update signal_candidates set published_signal_id = sid where id = c.id;
    made := made + 1;
  end loop;
  return made;
end $function$
;

alter table signals drop constraint if exists signals_close_text_status_check;
update signals set close_text_status = case close_text_status when 'ready' then 'approved' when 'pending' then 'pending_review' when 'gave_up' then 'rejected' else close_text_status end;
alter table signals add constraint signals_close_text_status_check check (close_text_status in ('none', 'pending_review', 'approved', 'rejected'));
alter table signals
  drop column if exists facts, drop column if exists explanation_status, drop column if exists explanation_text, drop column if exists explanation_version,
  drop column if exists explanation_attempts, drop column if exists explanation_failures, drop column if exists explanation_edited_by, drop column if exists explanation_edited_at,
  drop column if exists close_text_attempts, drop column if exists close_text_failures, drop column if exists close_text_next_at, drop column if exists close_text_until,
  drop column if exists close_text_edited_by, drop column if exists close_text_edited_at;
alter table signal_candidates
  drop column if exists ai_attempts, drop column if exists ai_failures, drop column if exists ai_next_at, drop column if exists ai_until, drop column if exists ai_edited_at;
update signal_candidates set ai_status = 'failed' where ai_status = 'gave_up';
alter table signal_candidates drop constraint if exists signal_candidates_ai_status_check;
alter table signal_candidates add constraint signal_candidates_ai_status_check check (ai_status in ('pending', 'done', 'failed', 'skipped'));

-- Whenever the text changes, however it was written, it goes back to waiting for approval.
create function hold_close_text() returns trigger language plpgsql as $$
begin
  if new.close_text is distinct from old.close_text then
    new.close_text_status := case when new.close_text is null then 'none' when new.close_text = '' then 'rejected' else 'pending_review' end;
    new.close_text_approved_at := null;
    new.close_text_approved_by := null;
  end if;
  return new;
end $$;
create trigger signals_hold_close_text before update of close_text on signals for each row execute function hold_close_text();

-- 3. Review actions, for the database owner and the review tool only. A text id is a candidate id for a reason and a signal id for a close.
create function approve_ai_text(p_kind text, p_id uuid, p_who text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_who), '') = '' then raise exception 'say who is approving'; end if;
  if p_kind = 'reason' then
    update signal_candidates set ai_approved_at = now(), ai_approved_by = p_who
    where id = p_id and nullif(ai_text, '') is not null;
    if not found then raise exception 'no generated text for that candidate'; end if;
    update signals s set reason = c.ai_text, reason_version = c.ai_version
    from signal_candidates c where c.id = p_id and s.candidate_id = c.id;
  elsif p_kind = 'close' then
    update signals set close_text_status = 'approved', close_text_approved_at = now(), close_text_approved_by = p_who
    where id = p_id and close_text_status = 'pending_review';
    if not found then raise exception 'that signal has no close text waiting for approval'; end if;
  else
    raise exception 'kind must be reason or close';
  end if;
end $$;

create function edit_ai_text(p_kind text, p_id uuid, p_who text, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_who), '') = '' or coalesce(trim(p_text), '') = '' then raise exception 'say who is editing and give the new text'; end if;
  if p_kind = 'reason' then
    update signal_candidates set ai_text = p_text, ai_status = 'done', ai_edited_by = p_who, ai_approved_at = null, ai_approved_by = null where id = p_id;
    if not found then raise exception 'no such candidate'; end if;
  elsif p_kind = 'close' then
    update signals set close_text = p_text where id = p_id;
    if not found then raise exception 'no such signal'; end if;
  else
    raise exception 'kind must be reason or close';
  end if;
end $$;

revoke all on function approve_ai_text(text, uuid, text), edit_ai_text(text, uuid, text, text), hold_close_text() from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20261128001800';
