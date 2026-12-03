-- Fix pass B4: wording for the strict figures, the since-gates window and the Profile line.
insert into app_copy (key, locale, text, version, max_len) values
  ('stats.headline.title', 'en', 'Counted at the best target reached', 1, 60),
  ('stats.strict.title', 'en', 'Held to the final exit', 1, 60),
  ('stats.strict.net', 'en', 'Net result', 1, 30),
  ('stats.strict.avg', 'en', 'Average per trade', 1, 30),
  ('stats.strict.pf', 'en', 'Profit factor', 1, 30),
  ('stats.strict.note', 'en', 'Every trade is followed to where it really ended: the stop, the last target or expiry. Plan with this figure.', 1, 140),
  ('stats.headline.note', 'en', 'A trade that reaches a target and then falls back to the stop still counts as a win here. This is not what holding it to the end would have paid.', 1, 170),
  ('stats.sample', 'en', '{n} signals, {from} to {to}', 1, 60),
  ('stats.sample.one', 'en', '1 signal, {from} to {to}', 1, 60),
  ('stats.since.title', 'en', 'Since the quality checks went live', 1, 60),
  ('stats.since.note', 'en', 'The quality checks went live on 30 Nov 2026 at 17:05 UTC. Results before that were produced under older rules.', 1, 140),
  ('stats.full.title', 'en', 'Full history', 1, 40),
  ('stats.window.none', 'en', 'No closed signals in this window yet.', 1, 60),
  ('stats.profile', 'en', 'Win rate {win} counted at the best target. Held to the final exit: {avg} per trade. {sample}.', 1, 150)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
