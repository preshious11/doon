-- Fix pass B2 and B5: wording for a signal that reached a target and then stopped, and the short risk lines.

insert into app_copy (key, locale, text, version, max_len) values
  ('closed.line.stopped_after_target', 'en', 'Reached target {n}, then came back to the stop. Counted as {result}; held to the stop it was {held}.', 1, 140),
  ('closed.line.expired_after_target', 'en', 'Reached target {n}, then the time ran out. Counted as {result}.', 1, 100),
  ('risk.signal', 'en', 'Trading can lose money. Signals are information, not advice. Check the levels with your broker before you act.', 1, 140),
  ('risk.size', 'en', 'This is an example, not advice. You can lose the amount you risk.', 1, 90)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
