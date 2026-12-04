-- Release pass 4.4: a maintenance switch and a minimum app version, both in app_flags, read by the app before anything else.
-- app_status() is the only thing the app can read before sign-in; it returns just these two values.
insert into app_flags (key, value) values ('maintenance_mode', 'false'), ('min_app_version', '0.0.0') on conflict (key) do nothing;

create or replace function app_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'maintenance', coalesce((select value from app_flags where key = 'maintenance_mode'), 'false') = 'true',
    'min_version', coalesce((select value from app_flags where key = 'min_app_version'), '0.0.0'))
$$;
revoke all on function app_status() from public;
grant execute on function app_status() to anon, authenticated;

insert into app_copy (key, locale, text, version, max_len) values
  ('maintenance.title', 'en', 'Doon is being updated', 1, 40),
  ('maintenance.body', 'en', 'Signals are paused for a short while. Please try again later.', 1, 120),
  ('update.title', 'en', 'Update needed', 1, 40),
  ('update.body', 'en', 'This version of Doon is no longer supported. Install the latest version to continue.', 1, 120),
  ('update.action', 'en', 'Update', 1, 20)
on conflict (key, locale) do nothing;
