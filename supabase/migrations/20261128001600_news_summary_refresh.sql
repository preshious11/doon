-- News summaries come from the publisher's own feed, nothing else. Articles stored before the summary limit was raised were cut short,
-- so each time a feed is read, an article already stored is brought in step with the feed's text when that text is longer.
do $$
declare def text;
begin
  select pg_get_functiondef('public.process_feed_response(uuid, integer, text, jsonb)'::regprocedure) into def;
  if def like '%Already stored: keep its summary%' then
    return;
  end if;
  if def not like '%-- Dedupe near-identical headlines, keeping the newest.%' then
    raise exception 'process_feed_response() does not have the expected text; nothing was changed';
  end if;
  def := replace(def, '  new_lm text;', '  new_lm text;
  fresh_summary text;');
  def := replace(def, '-- Dedupe near-identical headlines, keeping the newest.',
    '-- Already stored: keep its summary in step with the feed (the feed text can be longer than what was stored before).
    fresh_summary := summary;
    if fresh_summary is not null and exists (select 1 from news_articles n where n.url = link and coalesce(length(n.summary), 0) < length(fresh_summary)) then
      update news_articles n set summary = fresh_summary, paragraphs = array[fresh_summary] where n.url = link;
    end if;

    -- Dedupe near-identical headlines, keeping the newest.');
  execute def;
end $$;

-- Read every feed in full on the next run instead of answering "not modified".
update sources set etag = null, last_modified = null where url is not null;
