-- The credit read "Bitcoin sentiment: Source: Alternative.me" (two "Source"s). It now reads "Source: Alternative.me (Bitcoin sentiment)".
update data_sources set credit = 'Source: Alternative.me (Bitcoin sentiment)' where id = 'alternative-me';
insert into app_copy (key, locale, text, version, max_len) values
  ('quiet.checked', 'en', 'In the last 24 hours we checked {assets} on {timeframes}.', 1, 90),
  ('quiet.assets', 'en', '{n} assets', 1, 20),
  ('quiet.assets.one', 'en', '{n} asset', 1, 20),
  ('quiet.frames', 'en', '{n} timeframes', 1, 20),
  ('quiet.frames.one', 'en', '{n} timeframe', 1, 20)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
