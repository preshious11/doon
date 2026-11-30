insert into app_copy (key, locale, text, version, max_len) values
  ('verified.title', 'en', 'Email confirmed', 1, 40),
  ('verified.subtitle', 'en', 'Next, set up your account so we can show you the signals you care about.', 1, 100),
  ('verified.body', 'en', 'Next, tell us what you trade.', 1, 90),
  ('verified.button', 'en', 'Set up account', 1, 30)
on conflict (key, locale) do nothing;
delete from supabase_migrations.schema_migrations where version = '20261128002700';
