-- Rolls back 20261128002000_profile_display_name.sql. Names people have set are discarded.
revoke update (display_name) on public.profiles from authenticated;
alter table public.profiles drop column if exists display_name;
delete from public.app_copy where key like 'profile.name.%';
delete from supabase_migrations.schema_migrations where version = '20261128002000';
