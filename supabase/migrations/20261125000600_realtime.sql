-- Lets signed-in apps hear about new and changed signals, news and alerts as they happen.
alter publication supabase_realtime add table signals, signal_events, news_articles, market_alerts, lessons, assets;
