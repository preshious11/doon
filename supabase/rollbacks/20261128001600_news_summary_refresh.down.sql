-- Rolls back 20261128001600_news_summary_refresh.sql. Puts process_feed_response() back as it was and restores the feed caching headers.
-- Summaries already refreshed from the feeds are kept: they are the publishers' own text.
CREATE OR REPLACE FUNCTION public.process_feed_response(p_source_id uuid, p_status_code integer, p_content text, p_headers jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  doc xml;
  node xml;
  article_id uuid;
  headline text;
  hkey text;
  link text;
  summary text;
  picture text;
  published timestamptz;
  feed_category text;
  feed_name text;
  fails int;
  stored int := 0;
  new_etag text;
  new_lm text;
begin
  select name, category into feed_name, feed_category from sources where id = p_source_id;
  if not found then return 0; end if;

  -- 304 Not Modified: healthy, no new items.
  if p_status_code = 304 then
    insert into feed_health (source_id, last_success_at, consecutive_failures, paused_at)
    values (p_source_id, now(), 0, null)
    on conflict (source_id) do update
      set last_success_at = now(), consecutive_failures = 0, paused_at = null;
    return 0;
  end if;

  if p_status_code <> 200 or p_content is null then
    insert into feed_health (source_id, last_error_at, last_error, consecutive_failures)
    values (p_source_id, now(), 'HTTP ' || coalesce(p_status_code::text, 'null'), 1)
    on conflict (source_id) do update
      set last_error_at = now(),
          last_error = excluded.last_error,
          consecutive_failures = feed_health.consecutive_failures + 1
    returning consecutive_failures into fails;

    if fails >= 5 then
      update sources set is_active = false where id = p_source_id;
      update feed_health set paused_at = now() where source_id = p_source_id;
      insert into market_alerts (kind, severity, headline, body, dedupe_key, is_internal, is_sample)
      values ('feed_health', 'major', 'Feed paused: ' || feed_name,
              'Paused after ' || fails || ' consecutive failures (last error: HTTP ' || coalesce(p_status_code::text, 'null') || ').',
              'feed-paused:' || p_source_id || ':' || to_char(now() at time zone 'UTC', 'YYYYMMDD'),
              true, false)
      on conflict (dedupe_key) do nothing;
    end if;
    return 0;
  end if;

  begin
    doc := p_content::xml;
  exception when others then
    insert into feed_health (source_id, last_error_at, last_error, consecutive_failures)
    values (p_source_id, now(), 'XML parse error', 1)
    on conflict (source_id) do update
      set last_error_at = now(), last_error = 'XML parse error', consecutive_failures = feed_health.consecutive_failures + 1
    returning consecutive_failures into fails;
    if fails >= 5 then
      update sources set is_active = false where id = p_source_id;
      update feed_health set paused_at = now() where source_id = p_source_id;
      insert into market_alerts (kind, severity, headline, body, dedupe_key, is_internal, is_sample)
      values ('feed_health', 'major', 'Feed paused: ' || feed_name,
              'Paused after ' || fails || ' consecutive failures (XML parse error).',
              'feed-paused:' || p_source_id || ':' || to_char(now() at time zone 'UTC', 'YYYYMMDD'),
              true, false)
      on conflict (dedupe_key) do nothing;
    end if;
    return 0;
  end;

  new_etag := coalesce(p_headers ->> 'etag', p_headers ->> 'ETag');
  new_lm := coalesce(p_headers ->> 'last-modified', p_headers ->> 'Last-Modified');
  update sources
  set etag = coalesce(new_etag, etag),
      last_modified = coalesce(new_lm, last_modified)
  where id = p_source_id;

  insert into feed_health (source_id, last_success_at, consecutive_failures, paused_at)
  values (p_source_id, now(), 0, null)
  on conflict (source_id) do update
    set last_success_at = now(), consecutive_failures = 0, paused_at = null;

  for node in select unnest(xpath('//item', doc)) limit 25 loop
    headline := regexp_replace((xpath('string(//title)', node))[1]::text, '^\s+|\s+$', '', 'g');
    link := regexp_replace((xpath('string(//link)', node))[1]::text, '^\s+|\s+$', '', 'g');
    headline := replace(replace(replace(replace(replace(replace(headline, '&amp;', '&'), '&#8217;', '’'), '&#8216;', '‘'), '&#8220;', '“'), '&#8221;', '”'), '&#038;', '&');
    headline := replace(replace(replace(headline, '&#8211;', '–'), '&#8212;', '—'), '&#39;', '''');
    continue when coalesce(headline, '') = '' or coalesce(link, '') = '';

    summary := (xpath('string(//description)', node))[1]::text;
    summary := replace(replace(replace(replace(summary, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', '''');
    summary := replace(replace(summary, '&nbsp;', ' '), '&amp;', '&');
    summary := replace(replace(replace(replace(summary, '&#8230;', '…'), '&#8217;', '’'), '&#8216;', '‘'), '&#038;', '&');
    summary := replace(replace(replace(replace(summary, '&#8220;', '“'), '&#8221;', '”'), '&#8211;', '–'), '&#8212;', '—');
    summary := replace(summary, '[…]', '…');
    summary := regexp_replace(summary, '<[^>]*>', ' ', 'g');
    summary := regexp_replace(summary, 'The post .{0,200} appeared first on .{0,120}$', '');
    summary := regexp_replace(summary, '\s+', ' ', 'g');
    summary := nullif(trim(summary), '');
    -- Keep short snippet (~200 chars max).
    if length(summary) > 600 then
      summary := left(summary, 597);
      summary := regexp_replace(summary, '\s+\S*$', '') || '…';
    end if;

    picture := (regexp_match(node::text, 'url="(https?://[^"]+?\.(?:jpe?g|png|webp)[^"]*)"', 'i'))[1];
    picture := coalesce(picture, (regexp_match(node::text, '<img[^>]+src="(https?://[^"]+)"', 'i'))[1]);

    begin
      published := coalesce(nullif((xpath('string(//pubDate)', node))[1]::text, ''), (xpath('string(//*[local-name()="date"])', node))[1]::text)::timestamptz;
    exception when others then
      published := now();
    end;
    published := least(published, now());

    if feed_category = 'Learn' then
      continue when link not like '%/trading/%' or headline ~* '(analysis for|chart art|ta alert|premium strategy|fx watch|event guide|recap)';
      insert into lessons (title, level, category, body, url, source_name, cover_url, published_at, curated, sort_order)
      values (headline, lesson_level(headline || ' ' || coalesce(summary, '')), 'Article', coalesce(summary, headline), link,
              feed_name, picture, published, false, 100)
      on conflict (url) do nothing;
      continue;
    end if;

    -- Dedupe near-identical headlines, keeping the newest.
    hkey := trim(regexp_replace(lower(headline), '[^a-z0-9]+', ' ', 'g'));
    if exists (select 1 from news_articles where headline_key = hkey and published_at >= published) then
      continue;
    end if;
    delete from news_articles where headline_key = hkey and published_at < published;

    insert into news_articles (source_id, title, summary, url, category, source_name, paragraphs, image_url, published_at, is_sample, headline_key)
    values (p_source_id, headline, summary, link, feed_category, feed_name,
            case when summary is null then '{}' else array[summary] end, picture, published, false, hkey)
    on conflict (url) do nothing
    returning id into article_id;

    if article_id is not null then
      stored := stored + 1;
      insert into news_article_assets (article_id, asset_id)
      select article_id, a.id from assets a
      where exists (
        select 1 from unnest(a.news_keywords) k
        where lower(headline || ' ' || coalesce(summary, '')) ~ ('(^|[^a-z0-9])' || regexp_replace(k, '([.+*?()|\[\]{}^$\\])', '\\\1', 'g') || '([^a-z0-9]|$)')
      )
      on conflict do nothing;
    end if;
  end loop;

  return stored;
end $function$
;
update public.sources set etag = null, last_modified = 'Sat, 28 Nov 2026 18:25:20 GMT' where id = '376ee9e8-952d-4782-b722-6f54a21f12a0';
update public.sources set etag = 'W/"1fb5-UmEG4FjXTxtEkCSQ92/1yiyaDig"', last_modified = null where id = '3bbeb0b6-8fd1-4432-958f-1eed9857c0d6';
update public.sources set etag = null, last_modified = null where id = '4bd94185-9a6d-4949-b203-8bc6225e4074';
update public.sources set etag = null, last_modified = 'Sat, 28 Nov 2026 18:29:54 GMT' where id = '847ab267-a997-4640-bc98-bb3b760e35f6';
update public.sources set etag = '"4d08dbc57c84f815ea552df3a5dece4e"', last_modified = 'Sat, 28 Nov 2026 12:14:42 GMT' where id = '894edaf3-b6ad-4948-b7a2-3c7cf3da9759';
update public.sources set etag = null, last_modified = null where id = '8c1255ce-f377-49f6-bbf0-454dfa742e24';
update public.sources set etag = 'W/"b0085e3857a6caff5d3188e787965aad"', last_modified = null where id = 'f403c254-792e-4ebb-8c47-f772c328b17c';
delete from supabase_migrations.schema_migrations where version = '20261128001600';
