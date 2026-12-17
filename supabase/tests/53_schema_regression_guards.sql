-- Regression guards: fail when a migration rewrites a function or view and silently drops a safety property.
-- Run after every full migration replay on a test database.

-- test: vet_pending() retains all three safety markers added by the Dec 2026 fix
do $$
declare body text;
begin
  select prosrc into body
  from pg_proc
  where proname = 'vet_pending' and pronamespace = 'public'::regnamespace;

  assert body is not null, 'vet_pending() must exist';
  assert body like '%advisory%',
    'vet_pending() must hold an advisory lock (prevents two vetters running concurrently)';
  assert body like '%FOR UPDATE%' or body like '%for update%',
    'vet_pending() must use FOR UPDATE on the candidate cursor (prevents duplicate vetting)';
  assert body like '%publish_approved%',
    'vet_pending() must call publish_approved() when auto_publish is true';
end $$;

-- test: every public view used by authenticated users has security_invoker=true so RLS applies
do $$
declare v record; n int := 0;
begin
  for v in
    select c.relname
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public'
      and c.relkind = 'v'
      and not ('security_invoker=true' = any(coalesce(c.reloptions, '{}')))
      -- signal_history is intentionally excluded: it queries signal_audit (blocked for app
      -- roles) and must run as the owner to surface audit data without leaking reasons.
      and c.relname <> 'signal_history'
      -- views that are intentionally not security_invoker (staff-only, no anon/authenticated grant):
      and has_table_privilege('authenticated', c.oid, 'SELECT')
    order by c.relname
  loop
    raise warning 'view % has SELECT for authenticated but no security_invoker=true', v.relname;
    n := n + 1;
  end loop;
  assert n = 0, n || ' view(s) are readable by authenticated but lack security_invoker=true';
end $$;

-- test: every public table has row-level security enabled
do $$
declare n int;
begin
  select count(*) into n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  assert n = 0, n || ' public table(s) have row-level security switched off';
end $$;

-- test: signal_stats specifically has security_invoker (belt-and-suspenders; already covered above)
do $$
begin
  assert exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'signal_stats'
      and 'security_invoker=true' = any(coalesce(c.reloptions, '{}'))
  ), 'signal_stats must have security_invoker=true (dropped by migration 20261127000050; fixed by 20261216000350)';
end $$;
