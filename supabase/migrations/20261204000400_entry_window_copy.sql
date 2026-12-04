-- Wording for the entry window of a signal: how long it can still be entered, and what is shown after that.
insert into app_copy (key, locale, text, version, max_len) values
  ('signal.noLongerValid', 'en', 'No longer valid to enter', 1, 40),
  ('signal.validUntil', 'en', 'Valid to enter until {time}', 1, 60)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
