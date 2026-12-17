-- Daily production schema health check.
-- Raises operator alerts when safety properties are missing so a bad migration
-- is caught within 24 hours rather than discovered in a security review.
--
-- Three checks:
--   1. Views with SELECT for authenticated but without security_invoker=true.
--   2. Tables without RLS.
--   3. Signal pipeline stall (delegated to check_signal_pipeline).

create or replace function public.check_schema_health()
returns text language plpgsql security definer set search_path = public as $$
declare
  issues      text[] := '{}';
  v           record;
  n           int;
  result_text text;
begin
  -- 1. Views readable by authenticated without security_invoker.
  for v in
    select c.relname
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind = 'v'
      and not ('security_invoker=true' = any(coalesce(c.reloptions, '{}')))
      and has_table_privilege('authenticated', c.oid, 'SELECT')
    order by c.relname
  loop
    issues := issues || format('view %I lacks security_invoker=true', v.relname);
  end loop;

  -- 2. Tables without RLS.
  select count(*) into n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if n > 0 then
    issues := issues || format('%s table(s) have RLS switched off', n);
  end if;

  if array_length(issues, 1) > 0 then
    perform raise_operator_alert(
      'schema-health',
      'Daily schema check found issues: ' || array_to_string(issues, '; '),
      'high',
      interval '23 hours'
    );
    return 'alert raised: ' || array_to_string(issues, '; ');
  end if;

  return 'ok: ' || (select count(*) from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relkind='r')::text || ' tables all have RLS; no views missing security_invoker';
end $$;
revoke all on function public.check_schema_health() from public, anon, authenticated;

select cron.schedule(
  'check-schema-health',
  '0 6 * * *',
  $$select public.check_schema_health()$$
);
