-- A name people can set for themselves (Profile > Name). It is written through the same profile update as their other choices, and only
-- this column is opened for it; the terms columns stay closed.
alter table profiles add column if not exists display_name text check (display_name is null or char_length(display_name) between 1 and 50);
grant update (display_name) on profiles to authenticated;

-- Wording for the name sheet.

insert into app_copy (key, locale, text, version, max_len) values
  ('profile.name.title', 'en', 'Your name', 1, 30),
  ('profile.name.line', 'en', 'This is how we address you in the app.', 1, 80),
  ('profile.name.label', 'en', 'Name', 1, 20),
  ('profile.name.save', 'en', 'Save', 1, 20),
  ('profile.name.tooLong', 'en', 'Use 50 characters or fewer.', 1, 60),
  ('profile.name.failed', 'en', 'We couldn’t save your name. Check your connection and try again.', 1, 100),
  ('profile.name.add', 'en', 'Add your name', 1, 30)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
