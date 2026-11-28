-- test: a stored article takes a longer summary from the feed; a shorter or missing one never replaces it
do $$
declare src_id uuid; feed text; longer text := repeat('The central bank held rates and said it would watch the data closely. ', 4);
begin
  select id into src_id from sources where kind = 'rss' and category = 'Crypto' limit 1;
  delete from news_articles;
  feed := '<rss><channel><item><title>Rates held steady</title><link>https://example.com/refresh</link><description>Rates held.</description>'
    || '<pubDate>' || to_char(now() - interval '2 hours', 'Dy, DD Mon YYYY HH24:MI:SS +0000') || '</pubDate></item></channel></rss>';
  perform process_feed_response(src_id, 200, feed, '{}'::jsonb);
  assert (select summary from news_articles where url = 'https://example.com/refresh') = 'Rates held.', 'first read stores the short summary';

  feed := replace(feed, '<description>Rates held.</description>', '<description>' || longer || '</description>');
  perform process_feed_response(src_id, 200, feed, '{}'::jsonb);
  assert (select length(summary) from news_articles where url = 'https://example.com/refresh') = length(trim(longer)), 'a longer feed summary replaces the stored one';
  assert (select paragraphs[1] = summary from news_articles where url = 'https://example.com/refresh'), 'the article text follows';
  assert (select count(*) from news_articles) = 1, 'no duplicate article is made';

  feed := replace(feed, longer, 'Shorter.');
  perform process_feed_response(src_id, 200, feed, '{}'::jsonb);
  assert (select length(summary) from news_articles where url = 'https://example.com/refresh') = length(trim(longer)), 'a shorter feed summary never replaces a longer one';
end $$;
