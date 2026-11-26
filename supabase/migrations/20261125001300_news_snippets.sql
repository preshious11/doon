-- Better snippets, and forex and commodities feeds that carry them. Investing.com publishes headlines with no
-- summary and blocks article pages, so its stories could not have a snippet.
update sources set name = 'ActionForex', url = 'https://www.actionforex.com/feed/' where name = 'Investing.com' and category = 'Forex';
update sources set name = 'OilPrice', url = 'https://oilprice.com/rss/main' where name = 'Investing.com' and category = 'Commodities';

create or replace function store_news() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  pending record;
  doc xml;
  node xml;
  article_id uuid;
  headline text;
  link text;
  summary text;
  picture text;
  published timestamptz;
  feed_category text;
  feed_name text;
begin
  for pending in
    select r.request_id, r.source_id, h.content, h.status_code
    from news_requests r join net._http_response h on h.id = r.request_id
  loop
    delete from news_requests where request_id = pending.request_id;
    continue when pending.status_code <> 200 or pending.content is null;
    select name, category into feed_name, feed_category from sources where id = pending.source_id;
    begin
      doc := pending.content::xml;
    exception when others then
      continue;
    end;

    for node in select unnest(xpath('//item', doc)) limit 25 loop
      headline := trim((xpath('string(//title)', node))[1]::text);
      link := trim((xpath('string(//link)', node))[1]::text);
      continue when coalesce(headline, '') = '' or coalesce(link, '') = '';

      summary := (xpath('string(//description)', node))[1]::text;
      -- Some feeds escape their HTML, so decode first, then strip tags and boilerplate.
      summary := replace(replace(replace(replace(summary, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', '''');
      summary := replace(replace(summary, '&nbsp;', ' '), '&amp;', '&');
      -- Numeric entities the feeds commonly use.
      summary := replace(replace(replace(replace(summary, '&#8230;', '…'), '&#8217;', '’'), '&#8216;', '‘'), '&#038;', '&');
      summary := replace(replace(replace(replace(summary, '&#8220;', '“'), '&#8221;', '”'), '&#8211;', '–'), '&#8212;', '—');
      summary := replace(summary, '[…]', '…');
      summary := regexp_replace(summary, '<[^>]*>', ' ', 'g');
      summary := regexp_replace(summary, 'The post .{0,200} appeared first on .{0,120}$', '');
      summary := regexp_replace(summary, '\s+', ' ', 'g');
      summary := nullif(trim(summary), '');
      -- Keep a readable snippet: end on a full sentence when the text runs long.
      if length(summary) > 600 then
        summary := left(summary, 600);
        summary := coalesce(nullif(regexp_replace(summary, '^(.*[.!?])\s[^.!?]*$', '\1'), summary), summary || '…');
      end if;

      picture := (regexp_match(node::text, 'url="(https?://[^"]+?\.(?:jpe?g|png|webp)[^"]*)"', 'i'))[1];
      picture := coalesce(picture, (regexp_match(node::text, '<img[^>]+src="(https?://[^"]+)"', 'i'))[1]);

      begin
        published := coalesce(nullif((xpath('string(//pubDate)', node))[1]::text, ''), (xpath('string(//*[local-name()="date"])', node))[1]::text)::timestamptz;
      exception when others then
        published := now();
      end;

      insert into news_articles (source_id, title, summary, url, category, source_name, paragraphs, image_url, published_at, is_sample)
      values (pending.source_id, headline, summary, link, feed_category, feed_name,
              case when summary is null then '{}' else array[summary] end, picture, least(published, now()), false)
      on conflict (url) do nothing
      returning id into article_id;

      if article_id is not null then
        insert into news_article_assets (article_id, asset_id)
        select article_id, a.id from assets a
        where exists (
          select 1 from unnest(a.news_keywords) k
          where lower(headline || ' ' || coalesce(summary, '')) ~ ('(^|[^a-z0-9])' || regexp_replace(k, '([.+*?()|\[\]{}^$\\])', '\\\1', 'g') || '([^a-z0-9]|$)')
        )
        on conflict do nothing;
      end if;
    end loop;
  end loop;

  delete from news_articles where is_sample;
  delete from news_articles where published_at < now() - interval '14 days';
end $$;

-- Start the stories over so every one is stored with its snippet.
delete from news_articles;
