-- test: conditional 304 keeps feed healthy, 5 consecutive failures pause feed and raise internal alert
do $$
declare src_id uuid; h record;
begin
  select id into src_id from sources where kind = 'rss' and category = 'Crypto' limit 1;
  update sources set is_active = true where id = src_id;
  delete from feed_health where source_id = src_id;
  delete from market_alerts where is_internal;

  -- 304 Not Modified resets failures
  perform process_feed_response(src_id, 304, null, '{}'::jsonb);
  select * into h from feed_health where source_id = src_id;
  assert h.consecutive_failures = 0 and h.last_success_at is not null, '304 must mark healthy';

  -- 4 failures: still active
  for i in 1..4 loop
    perform process_feed_response(src_id, 503, 'err', '{}'::jsonb);
  end loop;
  assert (select is_active from sources where id = src_id), '4 failures must not pause feed yet';

  -- 5th failure: pauses feed and writes an internal alert (not visible to users)
  perform process_feed_response(src_id, 503, 'err', '{}'::jsonb);
  assert not (select is_active from sources where id = src_id), '5th failure must pause feed';
  assert (select paused_at is not null from feed_health where source_id = src_id), 'paused_at set';
  assert (select count(*) from market_alerts where is_internal and kind = 'feed_health') = 1, 'internal feed alert created';
end $$;

-- test: news snippet capped (~200 chars), near-identical headlines deduped keeping newest, keyword tagging, 30-day retention
do $$
declare
  src_id uuid; btc_id uuid;
  rss1 text; rss2 text;
  art record;
begin
  select id into src_id from sources where kind = 'rss' and category = 'Crypto' limit 1;
  select id into btc_id from assets where symbol = 'BTC/USDT';
  delete from news_articles;

  rss1 := '<rss><channel><item>'
    || '<title>Bitcoin rallies toward resistance!</title>'
    || '<link>https://example.com/1</link>'
    || '<description>' || repeat('Bitcoin price climbed steadily across major spot venues today. ', 6) || '</description>'
    || '<pubDate>' || to_char(now() - interval '2 hours', 'Dy, DD Mon YYYY HH24:MI:SS +0000') || '</pubDate>'
    || '</item></channel></rss>';

  rss2 := '<rss><channel><item>'
    || '<title>Bitcoin rallies toward resistance</title>'
    || '<link>https://example.com/2</link>'
    || '<description>Short update on Bitcoin.</description>'
    || '<pubDate>' || to_char(now() - interval '10 minutes', 'Dy, DD Mon YYYY HH24:MI:SS +0000') || '</pubDate>'
    || '</item></channel></rss>';

  perform process_feed_response(src_id, 200, rss1, '{"etag":"\"v1\""}'::jsonb);
  assert (select length(summary) <= 200 from news_articles where url = 'https://example.com/1'), 'snippet must be <= 200 chars';
  assert (select etag = '"v1"' from sources where id = src_id), 'etag saved';

  -- Near-identical headline (without punctuation) replaces older story
  perform process_feed_response(src_id, 200, rss2, '{}'::jsonb);
  assert (select count(*) from news_articles) = 1, 'near-identical headline must dedupe to 1 row';
  select * into art from news_articles limit 1;
  assert art.url = 'https://example.com/2', 'newer headline must win';
  assert exists (select 1 from news_article_assets where article_id = art.id and asset_id = btc_id), 'BTC keyword tagging must work';

  -- 30-day retention in store_news()
  insert into news_articles (source_id, title, url, category, source_name, published_at, is_sample)
  values (src_id, 'Old 40d story', 'https://example.com/old40', 'Crypto', 'CoinWire', now() - interval '40 days', false);
  perform store_news();
  assert not exists (select 1 from news_articles where url = 'https://example.com/old40'), 'articles older than 30 days must be pruned';
  assert exists (select 1 from news_articles where url = 'https://example.com/2'), 'recent articles kept';
end $$;
