-- Puts back the 10 app_copy rows that 20261128002200 deleted, and the watchlist title it changed. The app on main still reads all of them.
insert into app_copy (key, locale, text, version, max_len) values
  ('legal.modal.intro', 'en', 'Read both, then accept to continue. Signals are information, not financial advice.', 1, 110),
  ('legal.endMarker', 'en', 'End of the documents', 1, 40),
  ('legal.returning.title', 'en', 'Please confirm our terms', 1, 50),
  ('legal.returning.intro', 'en', 'You have not accepted the current Terms of use and Privacy policy yet. Read them and accept to keep using Doon.', 1, 140),
  ('profile.name.line', 'en', 'This is how we address you in the app.', 1, 80),
  ('setup.platforms.title', 'en', 'Where do you trade?', 1, 40),
  ('setup.platforms.line', 'en', 'Pick the platforms you use. Signals link out to them.', 1, 90),
  ('setup.platforms.button', 'en', 'Continue', 1, 20),
  ('setup.watchlist.line', 'en', 'Pick assets to keep an eye on. You can change this later.', 1, 90),
  ('setup.watchlist.button', 'en', 'Finish setup', 1, 20)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, updated_at = now();
update app_copy set text = 'What do you want to follow?' where key = 'setup.watchlist.title';
