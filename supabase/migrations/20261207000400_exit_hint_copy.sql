insert into app_copy (key, locale, text, version, max_len) values
 ('exit.hint', 'en', 'Tap back again to close the app', 1, 50)
on conflict (key, locale) do nothing;
