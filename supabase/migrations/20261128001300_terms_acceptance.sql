-- Terms and Privacy acceptance. Every signed-in person must have accepted the current version; the version they accepted
-- and when are stored on their profile. The current version is a backend switch, so publishing new terms needs no release.
alter table profiles add column if not exists terms_version text;
alter table profiles add column if not exists terms_accepted_at timestamptz;

insert into app_flags (key, value, description) values
  ('terms_version', '2026-11-24', 'Version of the Terms of use and Privacy policy people must accept. Change it when the documents change and everyone is asked again.')
on conflict (key) do nothing;

-- The only way to record acceptance: the version must be the current one, and it is stored for the signed-in person.
create or replace function accept_terms(p_version text) returns void
language plpgsql security definer set search_path = public as $$
declare current_version text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  select value into current_version from app_flags where key = 'terms_version';
  if current_version is null or p_version is distinct from current_version then
    raise exception 'these terms are out of date; reload and try again';
  end if;
  update profiles set terms_version = p_version, terms_accepted_at = now() where id = auth.uid();
end $$;

revoke all on function accept_terms(text) from public, anon;
grant execute on function accept_terms(text) to authenticated;

-- People cannot write the acceptance columns directly: update is limited to the columns the app saves, and insert is removed
-- (the profile row is created by the sign-up trigger).
revoke insert, update on profiles from authenticated;
grant update (experience_level, onboarding_step, onboarding_completed_at, updated_at) on profiles to authenticated;
