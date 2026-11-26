-- Phase 8 (Part C): News & feed hardening.
--   * 200-char snippets, normalized headline dedupe, 30-day retention.
--   * Conditional HTTP requests (ETag / Last-Modified), polite 15-min default polling, descriptive User-Agent.
--   * feed_health tracking: 5 consecutive failures pause the feed and raise an internal alert.

alter table sources
  add column if not exists etag text,
  add column if not exists last_modified text,
  add column if not exists poll_interval_minutes int not null default 15,
  add column if not exists last_polled_at timestamptz;

create table if not exists feed_health (
  source_id uuid primary key references sources(id) on delete cascade,
  last_success_at timestamptz,
  last_error_at timestamptz,
  last_error text,
  consecutive_failures int not null default 0,
  paused_at timestamptz
);
alter table feed_health enable row level security;
revoke all on feed_health from anon, authenticated;

alter table news_articles add column if not exists headline_key text;
update news_articles
set headline_key = trim(regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g'))
where headline_key is null;
create index if not exists news_articles_headline_key on news_articles (headline_key) where headline_key is not null;

-- Polite conditional fetch respecting per-feed poll_interval_minutes.
create or replace function fetch_news() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  feed record;
  hdrs jsonb;
  request bigint;
begin
  delete from news_requests where sent_at < now() - interval '1 hour';
  for feed in
    select id, url, etag, last_modified, poll_interval_minutes, last_polled_at
    from sources
    where kind = 'rss' and is_active and category is not null
      and (last_polled_at is null or last_polled_at <= now() - make_interval(mins => poll_interval_minutes))
  loop
    hdrs := jsonb_build_object('User-Agent', 'DoonNews/1.0 (+https://doon.app)');
    if feed.etag is not null then
      hdrs := hdrs || jsonb_build_object('If-None-Match', feed.etag);
    end if;
    if feed.last_modified is not null then
      hdrs := hdrs || jsonb_build_object('If-Modified-Since', feed.last_modified);
    end if;
    select net.http_get(url := feed.url, headers := hdrs, timeout_milliseconds := 15000) into request;
    insert into news_requests (request_id, source_id) values (request, feed.id);
    update sources set last_polled_at = now() where id = feed.id;
  end loop;
end $$;

-- Process a single feed response (extracted so DB tests can exercise health, dedupe, and snippets directly).
create or replace function process_feed_response(
  p_source_id uuid,
  p_status_code int,
  p_content text,
  p_headers jsonb default '{}'::jsonb
) returns int
language plpgsql security definer set search_path = public as $$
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
    if length(summary) > 200 then
      summary := left(summary, 197);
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
end $$;

create or replace function store_news() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare pending record;
begin
  for pending in
    select r.request_id, r.source_id, h.content, h.status_code, h.headers
    from news_requests r join net._http_response h on h.id = r.request_id
  loop
    delete from news_requests where request_id = pending.request_id;
    perform process_feed_response(pending.source_id, pending.status_code, pending.content, coalesce(pending.headers, '{}'::jsonb));
  end loop;

  delete from news_articles where is_sample;
  delete from news_articles where published_at < now() - interval '30 days';
  delete from lessons where not curated and published_at < now() - interval '90 days';
end $$;

revoke all on function fetch_news(), process_feed_response(uuid, int, text, jsonb), store_news() from public, anon, authenticated;
