-- The history line for a corrected result.
insert into app_copy (key, locale, text, version, max_len) values ('history.kind.result_corrected', 'en', 'Result corrected', 1, 40)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
