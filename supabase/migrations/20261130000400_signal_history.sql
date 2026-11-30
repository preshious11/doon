-- The full history of one signal for the signal detail screen: every event, plus any level that was ever corrected through the audited function.
-- Reasons and who made a correction stay private in signal_audit; the app only learns which level changed and from what to what.
create view signal_history as
select e.id::text as id, e.signal_id, e.kind::text as kind, e.price, e.occurred_at, null::jsonb as change
from signal_events e
union all
select a.id::text, a.signal_id, 'levels_changed', null, a.changed_at,
       (select coalesce(jsonb_object_agg(k, jsonb_build_object('from', a.old_values->k, 'to', a.new_values->k)), '{}'::jsonb)
        from jsonb_object_keys(a.new_values) k)
from signal_audit a where a.action = 'change_levels';

grant select on signal_history to authenticated;
revoke all on signal_history from anon;
