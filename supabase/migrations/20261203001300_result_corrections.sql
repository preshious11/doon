-- Fix pass: 57 corrected results. The tracker used to skip the candle that followed the signal candle; replaying the candle data from that candle gives a different outcome.
-- Each correction goes through the audited function (a signal_audit row with old and new values, the reason and who) and writes one visible result_corrected event.
-- A signal is only touched while it is still exactly in the state that was replayed (status, highest target, result), so running this twice, or on a database without these signals, changes nothing.
-- Signal levels are never touched: audited_signal_result_change accepts only result columns.
create or replace function audited_signal_result_change(p_signal uuid, p_changes jsonb, p_reason text, p_who text) returns void
language plpgsql security definer set search_path = public as $f$
declare o signals; bad text;
begin
  select * into o from signals where id = p_signal for update;
  if not found then raise exception 'No such signal'; end if;
  select k into bad from jsonb_object_keys(p_changes) k where k not in ('status', 'closed_at', 'result_r', 'result_pct', 'close_note', 'entry_reached_at', 'highest_tp') limit 1;
  if bad is not null then raise exception 'Only the result can be changed here, not %', bad; end if;
  insert into signal_audit (signal_id, action, changed_by, reason, old_values, new_values)
  values (p_signal, 'change_result', p_who, p_reason, jsonb_build_object('status', o.status, 'closed_at', o.closed_at, 'result_r', o.result_r, 'result_pct', o.result_pct, 'close_note', o.close_note, 'entry_reached_at', o.entry_reached_at, 'highest_tp', o.highest_tp), p_changes);
  perform set_config('doon.audited_override', 'on', true);
  update signals set
    status = case when p_changes ? 'status' then (p_changes->>'status')::signal_status else status end,
    closed_at = case when p_changes ? 'closed_at' then (p_changes->>'closed_at')::timestamptz else closed_at end,
    result_r = case when p_changes ? 'result_r' then (p_changes->>'result_r')::numeric else result_r end,
    result_pct = case when p_changes ? 'result_pct' then (p_changes->>'result_pct')::numeric else result_pct end,
    close_note = case when p_changes ? 'close_note' then p_changes->>'close_note' else close_note end,
    entry_reached_at = case when p_changes ? 'entry_reached_at' then (p_changes->>'entry_reached_at')::timestamptz else entry_reached_at end,
    highest_tp = case when p_changes ? 'highest_tp' then (p_changes->>'highest_tp')::int else highest_tp end
  where id = p_signal;
  perform set_config('doon.audited_override', 'off', true);
end $f$;

do $$
declare r record; n int := 0;
begin
  for r in select * from (values
  ('9c92c9cb-35c4-4a6e-9c56-78e79574ff0a', 'cancelled', 0, 'stopped', 1, 1, 3.5804, '2026-11-28T20:00:00.000Z', '2026-11-26T20:00:00.000Z'),
  ('dc2caf3d-5b53-4b3f-b2d6-0edc14e50e7f', 'cancelled', 0, 'stopped', 0, -1, -1.9823, '2026-11-26T20:00:00.000Z', '2026-11-26T17:00:00.000Z'),
  ('845448c4-325f-45f4-b813-aafa13c332cb', 'cancelled', 0, 'expired', 1, 1, 1.9868, '2026-11-27T12:05:03.910Z', '2026-11-26T17:00:00.000Z'),
  ('a3df11e2-0c81-406d-b024-5ba659485300', 'cancelled', 0, 'expired', 2, 2, 6.5559, '2026-11-27T12:10:07.705Z', '2026-11-26T17:00:00.000Z'),
  ('c5b9cd23-86b2-4d31-9389-fb2bbf7020b9', 'cancelled', 0, 'stopped', 0, -1, -1.805, '2026-11-26T19:00:00.000Z', '2026-11-26T17:00:00.000Z'),
  ('19c43275-8900-45b8-b10f-9012d09c180c', 'cancelled', 0, 'stopped', 0, -1, -0.4234, '2026-11-26T18:00:00.000Z', '2026-11-26T17:00:00.000Z'),
  ('fcc67b68-85ea-49cd-81c8-3c70a315a48c', 'expired', 2, 'cancelled', 0, null, null, '2026-11-26T19:00:00.000Z', null),
  ('2ee576e1-10fb-4d2c-ada6-2b347abffb40', 'cancelled', 0, 'expired', 1, 1, 1.716, '2026-11-27T15:05:04.769Z', '2026-11-26T20:00:00.000Z'),
  ('e6d3556b-e0a3-4284-be10-a2a895a0590e', 'cancelled', 0, 'tp3_hit', 3, 3, 3.5989, '2026-11-27T14:00:00.000Z', '2026-11-26T22:00:00.000Z'),
  ('48f7651f-ce12-4412-8627-0e6c0e607555', 'stopped', 1, 'stopped', 0, -1, -1.395, '2026-11-27T00:00:00.000Z', '2026-11-26T22:00:00.000Z'),
  ('a6e6d699-4010-4efc-9496-21ca99a41414', 'stopped', 2, 'stopped', 0, -1, -1.4033, '2026-11-27T00:00:00.000Z', '2026-11-26T23:00:00.000Z'),
  ('3c3eb3d7-1a68-4354-8dfe-18728beb904b', 'expired', 2, 'stopped', 0, -1, -1.9729, '2026-11-27T03:00:00.000Z', '2026-11-27T00:00:00.000Z'),
  ('5d0e8f59-4c3e-456b-8243-36e53f799bb0', 'expired', 2, 'stopped', 0, -1, -0.1458, '2026-11-27T03:00:00.000Z', '2026-11-27T02:00:00.000Z'),
  ('19c9eb98-c83b-4b2e-b2b0-ea53d713022b', 'expired', 0, 'stopped', 0, -1, -0.1332, '2026-11-27T02:00:00.000Z', '2026-11-27T02:00:00.000Z'),
  ('5260ddc8-b291-4af2-a726-7a764aa3e5a0', 'cancelled', 0, 'stopped', 1, 1, 1.0689, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('0a84dd59-babf-4514-a40a-e5e53aa8963c', 'cancelled', 0, 'stopped', 1, 1, 0.9463, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('7841f495-bc14-46e7-9a7d-76a3d217b362', 'cancelled', 0, 'stopped', 1, 1, 1.5875, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('c61d6093-fdca-48d9-9d14-0000150d6c1e', 'cancelled', 0, 'stopped', 1, 1, 1.2456, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('c6a7b8f5-d3ab-493d-a71c-dd0645a47dd9', 'cancelled', 0, 'tp3_hit', 3, 3, 4.1464, '2026-11-27T09:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('44d7e167-2a5a-434a-831c-9b28518c9665', 'cancelled', 0, 'stopped', 2, 2, 2.411, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('cc7ed2ae-e70a-4e9e-a4f2-66910367b984', 'cancelled', 0, 'stopped', 0, -1, -0.2169, '2026-11-27T04:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('4b3b7f69-a25d-4fac-ba9b-5c70783ded56', 'cancelled', 0, 'stopped', 1, 1, 1.5079, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('21958911-4de8-4342-809d-247a9fc1638a', 'cancelled', 0, 'stopped', 1, 1, 1.2422, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('98d017a8-eea8-4ad2-a777-0cbed703829a', 'cancelled', 0, 'stopped', 2, 2, 3.4045, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('b98c1eb5-47c7-49e8-a2db-78f328267497', 'cancelled', 0, 'stopped', 1, 1, 1.4206, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('374c4105-6025-4b62-8861-f03b0247ae30', 'cancelled', 0, 'stopped', 1, 1, 1.3265, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('accd0b1c-7a1f-4331-8f01-b53ee9559e9c', 'cancelled', 0, 'stopped', 1, 1, 2.0634, '2026-11-27T15:00:00.000Z', '2026-11-27T04:00:00.000Z'),
  ('baf4b745-7533-4a01-ad90-69c3936118da', 'cancelled', 0, 'stopped', 1, 1, 1.7842, '2026-11-27T15:00:00.000Z', '2026-11-27T06:00:00.000Z'),
  ('8d3906ec-39c8-48cf-a6c8-612d1acc1f87', 'cancelled', 0, 'tp3_hit', 3, 3, 3.3044, '2026-11-27T23:00:00.000Z', '2026-11-27T06:00:00.000Z'),
  ('4f86c700-9346-4b5e-a94e-658b59d65f73', 'cancelled', 0, 'expired', 1, 1, 0.7248, '2026-11-28T02:05:05.434Z', '2026-11-27T07:00:00.000Z'),
  ('ca5f275d-d451-47ae-acea-63dd7c8fc877', 'cancelled', 0, 'stopped', 1, 1, 1.1091, '2026-11-27T15:00:00.000Z', '2026-11-27T07:00:00.000Z'),
  ('acd26a61-2ca2-43ae-9d2b-bd745da8b56e', 'cancelled', 0, 'stopped', 1, 1, 1.2114, '2026-11-27T15:00:00.000Z', '2026-11-27T07:00:00.000Z'),
  ('52d69a46-c2a0-412a-9304-eafc3eb28b53', 'cancelled', 0, 'expired', 2, 1.99, 3.7443, '2026-11-28T04:10:05.990Z', '2026-11-27T09:00:00.000Z'),
  ('9c59ce66-5496-4729-aad4-dad278ce02c9', 'cancelled', 0, 'stopped', 1, 1, 1.2719, '2026-11-27T16:00:00.000Z', '2026-11-27T12:00:00.000Z'),
  ('a9f307b6-70a4-471f-90a4-f75b7a90a3e5', 'cancelled', 0, 'stopped', 0, -1, -1.5067, '2026-11-27T14:00:00.000Z', '2026-11-27T12:00:00.000Z'),
  ('26819d5b-9c2c-4c41-90fc-1be03247638b', 'stopped', 0, 'tp3_hit', 3, 3.01, 4.1503, '2026-11-27T13:00:00.000Z', '2026-11-27T12:00:00.000Z'),
  ('ba3da2b9-1c74-4ecc-9598-674ba18010bf', 'cancelled', 0, 'stopped', 0, -1, -5.4062, '2026-11-27T16:00:00.000Z', '2026-11-27T16:00:00.000Z'),
  ('f873e7c4-7e0d-47fb-a5f8-6e3cae85be8f', 'cancelled', 0, 'stopped', 0, -1, -1.2095, '2026-11-27T15:00:00.000Z', '2026-11-27T14:00:00.000Z'),
  ('4c9ca81e-3940-45c1-81c5-5cffeb2b15ae', 'cancelled', 0, 'tp3_hit', 3, 3, 4.8366, '2026-11-27T16:00:00.000Z', '2026-11-27T15:00:00.000Z'),
  ('1aff4938-36e1-40c4-af12-c0aaf66ec141', 'stopped', 2, 'stopped', 0, -1, -1.3148, '2026-11-27T15:00:00.000Z', '2026-11-27T15:00:00.000Z'),
  ('0a66366d-cb50-4359-aee3-ee44ebf7f7df', 'cancelled', 0, 'expired', 0, 0, 0, '2026-11-28T13:35:04.083Z', '2026-11-27T18:30:00.000Z'),
  ('63e74f8f-fea8-4850-a97c-65ada2d4c051', 'cancelled', 0, 'expired', 1, 1, 1.9577, '2026-11-29T01:05:05.886Z', '2026-11-28T06:00:00.000Z'),
  ('a9eeb9fe-2d5c-488b-94d9-d2c3e677103a', 'cancelled', 0, 'tp3_hit', 3, 3, 0.4258, '2026-11-30T14:00:00.000Z', '2026-11-30T01:00:00.000Z'),
  ('8435d7b3-1a55-4737-b3de-0ac841b0900c', 'cancelled', 0, 'expired', 1, 1, 1.5061, '2026-11-30T20:15:11.957Z', '2026-11-30T01:00:00.000Z'),
  ('e64c685d-8abd-450d-88ce-902429c48a62', 'cancelled', 0, 'stopped', 1, 1, 0.2092, '2026-12-01T04:00:00.000Z', '2026-11-30T10:00:00.000Z'),
  ('dd8b6b07-e8ed-4223-a805-5e3f67eeca85', 'cancelled', 0, 'expired', 2, 2, 0.3297, '2026-12-01T07:05:12.855Z', '2026-11-30T12:00:00.000Z'),
  ('73723bd5-e214-4505-a8c6-341d2e5aa72b', 'cancelled', 0, 'stopped', 1, 1, 0.1571, '2026-12-01T04:00:00.000Z', '2026-11-30T15:00:00.000Z'),
  ('8ae77963-b373-4e66-a488-0e82eec77608', 'cancelled', 0, 'stopped', 0, -1, -0.7301, '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z'),
  ('9d3854d2-e59c-4f72-8f5b-051b6296f000', 'cancelled', 0, 'stopped', 0, -1, -0.1294, '2026-12-01T16:00:00.000Z', '2026-12-01T16:00:00.000Z'),
  ('05936d10-1d6e-4f82-a64e-43da99771e23', 'cancelled', 0, 'expired', 1, 1, 1.9134, '2026-12-02T15:40:17.883Z', '2026-12-01T20:30:00.000Z'),
  ('98a39868-4236-4713-a87f-474b69fbf3bf', 'cancelled', 0, 'stopped', 2, 2, 0.3261, '2026-12-02T15:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('31be6708-72cc-416e-9c8c-4d60794fae68', 'cancelled', 0, 'expired', 2, 2, 0.384, '2026-12-03T05:05:15.330Z', '2026-12-02T10:00:00.000Z'),
  ('cd8bfb47-0f33-45b1-aada-25295c968f53', 'cancelled', 0, 'stopped', 1, 1, 0.1398, '2026-12-02T16:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('7b939ce5-6ca4-4b1a-8202-2d1176afb773', 'cancelled', 0, 'stopped', 1, 1, 0.1603, '2026-12-02T15:00:00.000Z', '2026-12-02T11:00:00.000Z'),
  ('3a8cc804-a1b4-4dd1-9cbf-04d45c099074', 'cancelled', 0, 'stopped', 0, -1, -0.2282, '2026-12-03T01:00:00.000Z', '2026-12-02T16:00:00.000Z'),
  ('6406a217-2c78-488e-b4e5-ff3d3af41011', 'cancelled', 0, 'tp2_hit', 2, 2, 0.3348, null, '2026-12-03T03:00:00.000Z'),
  ('3a5a5ea1-d726-4606-aa64-bff8a1222e72', 'cancelled', 0, 'tp2_hit', 2, 2, 0.3275, null, '2026-12-03T04:00:00.000Z')
  ) as v(id, was_status, was_tp, new_status, new_tp, new_r, new_pct, new_closed, new_entry)
  loop
    continue when not exists (select 1 from signals s where s.id = r.id::uuid and s.status::text = r.was_status and coalesce(s.highest_tp, 0) = r.was_tp);
    perform audited_signal_result_change(r.id::uuid,
      jsonb_build_object('status', r.new_status, 'highest_tp', r.new_tp, 'result_r', r.new_r, 'result_pct', r.new_pct, 'closed_at', r.new_closed::timestamptz,
                         'entry_reached_at', r.new_entry::timestamptz, 'close_note', 'Result corrected: the candle after the signal candle was not checked when this signal was first tracked.'),
      'tracker skipped the first candle after the signal candle; replayed from candle data', 'fix-pass');
    insert into signal_events (signal_id, kind, price, note)
    values (r.id::uuid, 'result_corrected', null, 'Result corrected: was ' || r.was_status || case when r.was_tp > 0 then ' after target ' || r.was_tp else '' end || ', now ' || r.new_status || case when r.new_tp > 0 then ' after target ' || r.new_tp else '' end);
    n := n + 1;
  end loop;
  raise notice 'corrected % signals', n;
end $$;
