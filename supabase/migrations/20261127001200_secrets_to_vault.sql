-- Secrets move from a plain-text table into Supabase Vault (encrypted at rest). The three functions that read them
-- (invoke_run_pipeline, refresh_quotes, ingest_candles) now call get_secret(); nothing else can.

select vault.create_secret(s.value, s.key, 'moved from app_secrets')
from app_secrets s
where not exists (select 1 from vault.secrets v where v.name = s.key);

create function get_secret(p_name text) returns text
language sql stable security definer set search_path = public, vault, pg_temp as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1
$$;
revoke all on function get_secret(text) from public, anon, authenticated;

do $$
declare r record; def text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc like '%from app_secrets where key = %'
  loop
    def := pg_get_functiondef(r.oid);
    def := regexp_replace(def, 'from app_secrets where key = ''([a-z_]+)''', 'from (select public.get_secret(''\1'') as value) s', 'g');
    execute def;
  end loop;
end $$;
