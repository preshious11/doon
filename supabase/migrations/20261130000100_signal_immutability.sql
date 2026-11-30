-- A published signal's direction, timeframe, entry, stop and targets can never be updated, and a published signal can never be deleted,
-- except through audited_signal_change() / audited_signal_delete(), which write a row to signal_audit first.
-- Status, results and text columns stay writable: the outcome worker and the text pipeline keep working unchanged.

create table signal_audit (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null,            -- no foreign key: the row must outlive a deleted signal
  action text not null check (action in ('change_levels', 'delete')),
  changed_by text not null,
  reason text not null check (length(btrim(reason)) > 0),
  old_values jsonb not null,
  new_values jsonb,
  changed_at timestamptz not null default now()
);
create index signal_audit_signal on signal_audit (signal_id, changed_at);
alter table signal_audit enable row level security;
revoke all on signal_audit from public, anon, authenticated;

-- The guard lets a write through only inside the two audited functions below (they set a transaction-local switch and run as the owner).
create function signal_override_open() returns boolean language sql stable as $$
  select coalesce(current_setting('doon.audited_override', true), '') = 'on' and current_user = 'postgres'
$$;

create function guard_signal_levels() returns trigger language plpgsql as $$
begin
  if (new.direction, new.timeframe, new.entry_price, new.stop_loss, new.tp1, new.tp2, new.tp3)
     is distinct from (old.direction, old.timeframe, old.entry_price, old.stop_loss, old.tp1, old.tp2, old.tp3)
     and not signal_override_open() then
    raise exception 'A published signal''s direction, timeframe, entry, stop and targets cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger signals_levels_locked before update on signals for each row execute function guard_signal_levels();

create function guard_signal_delete() returns trigger language plpgsql as $$
begin
  if not signal_override_open() then
    raise exception 'Signals and their events are never deleted' using errcode = 'insufficient_privilege';
  end if;
  return old;
end $$;
drop trigger signals_no_delete on signals;
drop trigger signal_events_no_delete on signal_events;
create trigger signals_no_delete before delete on signals for each row execute function guard_signal_delete();
create trigger signal_events_no_delete before delete on signal_events for each row execute function guard_signal_delete();

create function forbid_truncate() returns trigger language plpgsql as $$
begin raise exception 'Signals and their events are never deleted' using errcode = 'insufficient_privilege'; end $$;
create trigger signals_no_truncate before truncate on signals for each statement execute function forbid_truncate();
create trigger signal_events_no_truncate before truncate on signal_events for each statement execute function forbid_truncate();

create function audited_signal_change(p_signal uuid, p_changes jsonb, p_reason text, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare o signals; bad text;
begin
  select * into o from signals where id = p_signal for update;
  if not found then raise exception 'No such signal'; end if;
  select k into bad from jsonb_object_keys(p_changes) k
   where k not in ('direction', 'timeframe', 'entry_price', 'stop_loss', 'tp1', 'tp2', 'tp3') limit 1;
  if bad is not null then raise exception 'Only levels can be changed here, not %', bad; end if;
  insert into signal_audit (signal_id, action, changed_by, reason, old_values, new_values)
  values (p_signal, 'change_levels', p_who, p_reason,
    jsonb_build_object('direction', o.direction, 'timeframe', o.timeframe, 'entry_price', o.entry_price, 'stop_loss', o.stop_loss, 'tp1', o.tp1, 'tp2', o.tp2, 'tp3', o.tp3),
    p_changes);
  perform set_config('doon.audited_override', 'on', true);
  update signals set
    direction = case when p_changes ? 'direction' then (p_changes->>'direction')::direction else direction end,
    timeframe = case when p_changes ? 'timeframe' then (p_changes->>'timeframe')::timeframe else timeframe end,
    entry_price = case when p_changes ? 'entry_price' then (p_changes->>'entry_price')::numeric else entry_price end,
    stop_loss = case when p_changes ? 'stop_loss' then (p_changes->>'stop_loss')::numeric else stop_loss end,
    tp1 = case when p_changes ? 'tp1' then (p_changes->>'tp1')::numeric else tp1 end,
    tp2 = case when p_changes ? 'tp2' then (p_changes->>'tp2')::numeric else tp2 end,
    tp3 = case when p_changes ? 'tp3' then (p_changes->>'tp3')::numeric else tp3 end
  where id = p_signal;
  perform set_config('doon.audited_override', 'off', true);
end $$;

create function audited_signal_delete(p_signal uuid, p_reason text, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare o signals;
begin
  select * into o from signals where id = p_signal for update;
  if not found then raise exception 'No such signal'; end if;
  insert into signal_audit (signal_id, action, changed_by, reason, old_values)
  values (p_signal, 'delete', p_who, p_reason, to_jsonb(o));
  perform set_config('doon.audited_override', 'on', true);
  delete from signal_sources where signal_id = p_signal;
  delete from signal_events where signal_id = p_signal;
  delete from signal_marks where signal_id = p_signal;
  delete from market_alerts where signal_id = p_signal;
  update signal_candidates set published_signal_id = null where published_signal_id = p_signal;
  delete from signals where id = p_signal;
  perform set_config('doon.audited_override', 'off', true);
end $$;

revoke all on function audited_signal_change(uuid, jsonb, text, text), audited_signal_delete(uuid, text, text) from public, anon, authenticated;
grant execute on function audited_signal_change(uuid, jsonb, text, text), audited_signal_delete(uuid, text, text) to service_role;

revoke all on function signal_override_open(), guard_signal_levels(), guard_signal_delete(), forbid_truncate() from public, anon, authenticated;
