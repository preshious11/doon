-- Fix pass B3: 25 written explanations (versions 1 and 2) were accepted before the wording filter was tightened on 30 Nov 2026 (commit b994df5)
-- and were never checked again. Re-running today's filter over every ready text finds these 25 (24 forward-looking wording, 1 describes a result).
-- Their text is kept for the record but no longer shown: they are sent back through the normal pipeline when the signal is still open
-- (the pipeline writes a new text and checks it with the current filter), and set to gave_up when it has closed, because the pipeline
-- only writes texts for signals that are still open. Either way the signal shows its measured facts until a new text passes.
update signal_candidates k set
  ai_status = case when s.status in ('active', 'tp1_hit', 'tp2_hit') then 'pending' else 'gave_up' end,
  ai_attempts = 0,
  ai_failures = '[]'::jsonb,
  ai_next_at = case when s.status in ('active', 'tp1_hit', 'tp2_hit') then now() else null end,
  ai_until = case when s.status in ('active', 'tp1_hit', 'tp2_hit') then now() + interval '24 hours' else k.ai_until end
from signals s
where s.candidate_id = k.id and not s.is_sample and k.ai_status = 'done'
  and s.id in (
  '9202d3c5-de1e-4ced-b796-ef815daa6270',
  'ee25acca-0c88-437f-9f7b-827698aa213f',
  'de3eb53f-7115-400d-9182-96ff2503e56f',
  '579605cc-3cf5-40a9-b3fc-0c214c74e3e7',
  '813ba244-a5e6-4050-a2f0-643a6db3d0c8',
  '8942d051-d613-4031-b782-d058a9828ed3',
  'a196b7fe-b120-4f3c-8463-445253a9fa31',
  'dd4b0175-9f07-40e7-8bf6-8adf7d9b8436',
  '429b0185-ebb9-47bb-8c5d-d4b85a7a1a28',
  '24586f40-c61c-4769-9499-87d4ce722588',
  '3ce6a1a6-e5e6-4f42-99c4-d3e12266ae62',
  'a397ba4c-a785-48be-8f72-5662e32e92bf',
  'e6ec0d96-abcb-4275-aff5-b0422c3b15ef',
  '492c739c-00cf-44ef-b4ba-b0c10f494820',
  '51d69d9b-1b20-4701-9897-959715dd0676',
  'f0580443-a6c6-4a7e-8a7e-59b9bfa6f21d',
  '3f95e5ad-aa14-443a-b8ba-895df78fe28e',
  'd0c34d3a-64a9-4401-9657-3f594705bae4',
  'ce8cece6-4c7e-4346-ae2a-31d67375df3e',
  'a9eeb9fe-2d5c-488b-94d9-d2c3e677103a',
  '8435d7b3-1a55-4737-b3de-0ac841b0900c',
  'cad4d57f-e750-41e2-8bd2-0d84d6d6c7dd',
  '5befb351-01d7-456f-b34a-ab147352938f',
  '70e22ef4-d8cc-4c8e-85cf-1814769e50eb',
  'ab85a344-c9cd-4ac8-8c04-c53744a106e1'
);
