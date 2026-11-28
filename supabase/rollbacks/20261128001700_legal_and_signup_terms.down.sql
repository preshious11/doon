-- Rolls back 20261128001700_legal_and_signup_terms.sql. Puts handle_new_user() back as it was and removes the legal table, the
-- current_legal() function and the legal.* wording. Accounts made while it was in place keep their recorded terms version.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  insert into profiles (id) values (new.id);
  insert into notification_settings (user_id) values (new.id);
  return new;
end $$;
drop function if exists public.current_legal();
drop table if exists public.legal_documents;
delete from public.app_copy where key like 'legal.%';
delete from supabase_migrations.schema_migrations where version = '20261128001700';
