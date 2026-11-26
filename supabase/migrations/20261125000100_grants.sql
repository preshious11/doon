-- This project grants nothing by default. Row-level security still decides which rows are visible.
grant usage on schema public to anon, authenticated, service_role;

grant select on experience_levels, assets, platforms, platform_assets, latest_prices, signals,
  signal_events, news_articles, news_article_assets, market_alerts, lessons to authenticated;

grant select, insert, update, delete on user_markets, user_platforms, watchlist_items, push_tokens to authenticated;
grant select, insert, update on profiles, notification_settings to authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
