-- Rolls back 20261128001300_terms_acceptance.sql. Restores the grants on profiles exactly as they were before it (taken from the live database).
-- Dropping the columns discards any terms acceptances recorded since; export them first if they are needed.
drop function if exists public.accept_terms(text);
delete from public.app_flags where key = 'terms_version';
alter table public.profiles drop column if exists terms_version;
alter table public.profiles drop column if exists terms_accepted_at;
revoke all on public.profiles from anon;
grant MAINTAIN on public.profiles to anon;
revoke all on public.profiles from authenticated;
grant INSERT, MAINTAIN, SELECT, UPDATE on public.profiles to authenticated;
revoke all on public.profiles from service_role;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.profiles to service_role;
-- there were no column-level grants before.
delete from supabase_migrations.schema_migrations where version = '20261128001300';
