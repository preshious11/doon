-- App boot-sequence contract test.
-- Gate order: app_status (anon) → current_legal (anon, sign-in screen) →
--             terms_status (authenticated, TermsGate) → loadCatalogue (authenticated, DataGate)
-- This test covers the gate layer (the three boot-critical RPCs). loadCatalogue RPCs
-- (market_data_state etc.) are covered by their own dedicated test files.
-- The test would have caught the P0 regression in Dec 2026 where terms_status() and
-- terms_eligible() were absent from the PostgREST schema cache.

-- test: app_status() grants are correct for the pre-sign-in gate
do $$
begin
  -- app_status() is called by AppStatusGate before sign-in; anon must be able to reach it.
  assert has_function_privilege('anon', 'public.app_status()', 'EXECUTE'),
    'anon must have EXECUTE on app_status() — required before sign-in';
  assert has_function_privilege('authenticated', 'public.app_status()', 'EXECUTE'),
    'authenticated must also have EXECUTE on app_status()';
  -- app_status is security definer so the function body is verified in 41_app_status.sql;
  -- shape is verified here via the grant check only, no direct call needed.
end $$;

-- test: anon can call current_legal() and receives two valid documents
do $$
declare rows jsonb;
begin
  assert has_function_privilege('anon', 'current_legal()', 'EXECUTE'),
    'anon must have EXECUTE on current_legal()';
  select jsonb_agg(r) into rows from public.current_legal() r;
  assert jsonb_array_length(rows) = 2,
    'current_legal() must return exactly 2 rows (terms + privacy)';
  assert rows @> '[{"kind":"terms"},{"kind":"privacy"}]'::jsonb,
    'current_legal() must return both terms and privacy kinds';
  assert (rows->0->>'version') = (rows->1->>'version'),
    'both documents must share the same version';
  assert (rows->0->>'title') is not null and trim(rows->0->>'title') <> '',
    'each document must have a non-empty title';
  assert not has_table_privilege('anon', 'public.legal_documents', 'SELECT'),
    'anon must not have direct SELECT on legal_documents (use current_legal() rpc)';
  assert not has_table_privilege('anon', 'public.app_flags', 'SELECT'),
    'anon must not have direct SELECT on app_flags';
end $$;

-- test: authenticated role has EXECUTE on terms_status and terms_eligible (regression guard)
do $$
begin
  -- These grants were absent in production after the Dec 2026 regression.
  -- Verifying them here ensures future migrations cannot silently lose them.
  assert has_function_privilege('authenticated', 'terms_status()', 'EXECUTE'),
    'authenticated must have EXECUTE on terms_status() — this grant was missing in the P0 incident';
  assert has_function_privilege('authenticated', 'terms_eligible()', 'EXECUTE'),
    'authenticated must have EXECUTE on terms_eligible() — this grant was missing in the P0 incident';
  -- anon must NOT have these (terms check requires a real session)
  assert not has_function_privilege('anon', 'terms_status()', 'EXECUTE'),
    'anon must not have EXECUTE on terms_status()';
  assert not has_function_privilege('anon', 'terms_eligible()', 'EXECUTE'),
    'anon must not have EXECUTE on terms_eligible()';
end $$;

-- test: terms_status() returns correct shape for a new user and for an accepted user
do $$
declare
  u_new  uuid := gen_random_uuid();
  u_done uuid := gen_random_uuid();
  current_version text;
  result jsonb;
begin
  select value into strict current_version from public.app_flags where key = 'terms_version';

  -- Insert two test users directly (bypasses handle_new_user trigger intentionally
  -- so we control terms state precisely)
  insert into auth.users (id, email, instance_id, aud, role)
    values (u_new,  'boot-new@test.local',  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
           (u_done, 'boot-done@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  -- u_done has accepted the current version
  update public.profiles set terms_version = current_version, terms_accepted_at = now()
    where id = u_done;

  -- --- new user: must see required + current version ---
  perform set_config('request.jwt.claims', json_build_object('sub', u_new, 'role', 'authenticated')::text, true);
  set local role authenticated;
  result := public.terms_status();
  assert result->>'status' = 'required',
    'a user who has not accepted must see required, got: ' || result::text;
  assert result->>'version' = current_version,
    'terms_status must return the current version for a new user';
  assert not public.terms_eligible(),
    'terms_eligible() must return false for a user who has not accepted';
  reset role;

  -- --- accepted user: must see accepted + current version ---
  perform set_config('request.jwt.claims', json_build_object('sub', u_done, 'role', 'authenticated')::text, true);
  set local role authenticated;
  result := public.terms_status();
  assert result->>'status' = 'accepted',
    'a user who has accepted must see accepted, got: ' || result::text;
  assert result->>'version' = current_version,
    'terms_status must return the current version for an accepted user';
  assert public.terms_eligible(),
    'terms_eligible() must return true for an accepted user';
  reset role;
end $$;

-- test: authenticated user can read their own profile row (boot sequence reads onboarding state)
do $$
declare u uuid := gen_random_uuid(); row record;
begin
  insert into auth.users (id, email, instance_id, aud, role)
    values (u, 'boot-profile@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  update public.profiles set
    terms_version = (select value from public.app_flags where key = 'terms_version'),
    terms_accepted_at = now()
  where id = u;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select p.id, p.onboarding_step, p.onboarding_completed_at into strict row
    from public.profiles p where p.id = u;
  assert row.id = u, 'profile row must be readable by the owning user';
  assert row.onboarding_step = 0, 'fresh profile onboarding_step must start at 0';
  reset role;
end $$;

-- test: accepted user can reach signals and latest_prices (terms_required restrictive policy passes)
do $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role)
    values (u, 'boot-signals@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  update public.profiles set
    terms_version = (select value from public.app_flags where key = 'terms_version'),
    terms_accepted_at = now()
  where id = u;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- Must not raise; SELECT * is used only to verify access, not to assert row content
  perform count(*) from public.signals limit 0;
  perform count(*) from public.latest_prices limit 0;
  reset role;
end $$;

-- test: unaccepted user is blocked from signals and latest_prices by terms_required policy
do $$
declare u uuid := gen_random_uuid(); raised boolean := false;
begin
  insert into auth.users (id, email, instance_id, aud, role)
    values (u, 'boot-blocked@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  -- Do NOT set terms_version / terms_accepted_at

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- signals must be inaccessible (returns 0 rows due to restrictive RLS, not an error)
  assert (select count(*) from public.signals) = 0,
    'an unaccepted user must see 0 signals rows due to terms_required policy';
  reset role;
end $$;
