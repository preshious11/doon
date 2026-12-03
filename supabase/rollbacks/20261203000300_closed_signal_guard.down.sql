drop trigger if exists signals_closed_locked on signals;
drop function if exists guard_closed_signal();
drop function if exists audited_signal_result_change(uuid, jsonb, text, text);
alter table signal_audit drop constraint if exists signal_audit_action_check;
alter table signal_audit add constraint signal_audit_action_check check (action in ('change_levels', 'delete'));
