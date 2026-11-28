-- Generated text is held until a person approves it. Until then people see the plain rule-based text: the rule explanation for a
-- new signal, and the plain sentence for a close. Signals themselves still publish automatically; only the generated words wait.

-- 1. Reasons. A candidate's generated text is used at publish time only if it was approved before then. Approving it later
--    replaces the plain text on the published signal.
alter table signal_candidates
  add column ai_approved_at timestamptz,
  add column ai_approved_by text;

do $$
declare def text;
begin
  select pg_get_functiondef('public.publish_approved()'::regprocedure) into def;
  if def not like '%nullif(c.ai_text, '''')%' then
    raise exception 'publish_approved() does not have the expected text handling; nothing was changed';
  end if;
  def := replace(def, 'coalesce(nullif(c.ai_text, ''''), c.rationale)',
    'coalesce(nullif(case when c.ai_approved_at is not null then c.ai_text end, ''''), c.rationale)');
  def := replace(def, 'case when nullif(c.ai_text, '''') is not null then c.ai_version end',
    'case when c.ai_approved_at is not null and nullif(c.ai_text, '''') is not null then c.ai_version end');
  execute def;
end $$;

-- 2. Close texts. status: none (not written yet), pending_review (written, not shown), approved (shown), rejected (failed the checks;
--    the draft and the reason are kept for the reviewer).
alter table signals
  add column close_text_status text not null default 'none' check (close_text_status in ('none', 'pending_review', 'approved', 'rejected')),
  add column close_text_draft text,
  add column close_text_note text,
  add column close_text_facts jsonb,
  add column close_text_approved_at timestamptz,
  add column close_text_approved_by text;

update signals set close_text_status = case
  when close_text is null then 'none'
  when close_text = '' then 'rejected'
  else 'pending_review' end;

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
