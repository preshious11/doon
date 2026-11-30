-- Empty states that say why there is nothing to show: a closed market, or a market with no signals.

insert into app_copy (key, locale, text, version, max_len) values
  ('closed.title.stocks', 'en', 'The stock market is closed', 1, 40),
  ('closed.title.forex', 'en', 'The forex market is closed', 1, 40),
  ('closed.title.indices', 'en', 'Index markets are closed', 1, 40),
  ('closed.title.commodities', 'en', 'Commodity markets are closed', 1, 40),
  ('closed.title.several', 'en', 'Your markets are closed', 1, 40),
  ('closed.body', 'en', 'New signals appear when trading opens.', 1, 90),
  ('signals.empty.market.title', 'en', 'No {market} signals right now', 1, 40),
  ('signals.empty.market.body', 'en', 'New signals appear here as soon as they are live.', 1, 90),
  ('market.noun.crypto', 'en', 'crypto', 1, 20),
  ('market.noun.forex', 'en', 'forex', 1, 20),
  ('market.noun.stocks', 'en', 'stock', 1, 20),
  ('market.noun.indices', 'en', 'index', 1, 20),
  ('market.noun.commodities', 'en', 'commodity', 1, 20)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
