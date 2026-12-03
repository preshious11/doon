-- Fix pass A5: a closed signal can no longer be reopened or have its result rewritten, even by the server key.
-- Only audited_signal_result_change(), which writes signal_audit first, can change those columns on a closed signal.
-- The text pipeline keeps working: reason and explanation columns are not guarded.

alter table signal_audit drop constraint if exists signal_audit_action_check;
alter table signal_audit add constraint signal_audit_action_check check (action in ('change_levels', 'delete', 'change_result'));

create or replace function guard_closed_signal() returns trigger language plpgsql as $$
begin
  if old.status in ('tp3_hit', 'stopped', 'expired', 'cancelled')
     and (new.status, new.closed_at, new.result_r, new.result_pct, new.close_note, new.entry_reached_at, new.highest_tp, new.published_at, new.expires_at, new.is_sample, new.rule, new.candidate_id)
         is distinct from
         (old.status, old.closed_at, old.result_r, old.result_pct, old.close_note, old.entry_reached_at, old.highest_tp, old.published_at, old.expires_at, old.is_sample, old.rule, old.candidate_id)
     and not signal_override_open() then
    raise exception 'A closed signal cannot be reopened or have its result changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists signals_closed_locked on signals;
create trigger signals_closed_locked before update on signals for each row execute function guard_closed_signal();

create or replace function audited_signal_result_change(p_signal uuid, p_changes jsonb, p_reason text, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare o signals; bad text;
begin
  select * into o from signals where id = p_signal for update;
  if not found then raise exception 'No such signal'; end if;
  select k into bad from jsonb_object_keys(p_changes) k
   where k not in ('status', 'closed_at', 'result_r', 'result_pct', 'close_note') limit 1;
  if bad is not null then raise exception 'Only the result can be changed here, not %', bad; end if;
  insert into signal_audit (signal_id, action, changed_by, reason, old_values, new_values)
  values (p_signal, 'change_result', p_who, p_reason,
    jsonb_build_object('status', o.status, 'closed_at', o.closed_at, 'result_r', o.result_r, 'result_pct', o.result_pct, 'close_note', o.close_note),
    p_changes);
  perform set_config('doon.audited_override', 'on', true);
  update signals set
    status = case when p_changes ? 'status' then (p_changes->>'status')::signal_status else status end,
    closed_at = case when p_changes ? 'closed_at' then (p_changes->>'closed_at')::timestamptz else closed_at end,
    result_r = case when p_changes ? 'result_r' then (p_changes->>'result_r')::numeric else result_r end,
    result_pct = case when p_changes ? 'result_pct' then (p_changes->>'result_pct')::numeric else result_pct end,
    close_note = case when p_changes ? 'close_note' then p_changes->>'close_note' else close_note end
  where id = p_signal;
  perform set_config('doon.audited_override', 'off', true);
end $$;
revoke all on function audited_signal_result_change(uuid, jsonb, text, text), guard_closed_signal() from public, anon, authenticated;
grant execute on function audited_signal_result_change(uuid, jsonb, text, text) to service_role;
