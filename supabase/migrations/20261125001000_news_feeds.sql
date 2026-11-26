-- Live market news. The database fetches public RSS feeds on a schedule, stores each headline with its summary,
-- image and link, and ties every story to the assets it mentions. Only the headline, a short summary and a link
-- to the original story are kept; the app sends readers to the publisher for the full article.

alter table sources add column category text;
alter table news_articles add column image_url text;
-- The development samples all pointed at one address; give each its own before enforcing uniqueness.
update news_articles set url = url || '#' || id where is_sample;
create unique index news_articles_url on news_articles (url);
alter table assets add column news_keywords text[] not null default '{}';

update assets set news_keywords = case symbol
  when 'BTC/USDT' then '{bitcoin,btc}' when 'BTC/EUR' then '{bitcoin,btc}'
  when 'ETH/USDT' then '{ethereum,ether,eth}' when 'SOL/USDT' then '{solana}' when 'XRP/USDT' then '{xrp,ripple}'
  when 'BNB/USDT' then '{bnb,binance coin}' when 'DOGE/USDT' then '{dogecoin,doge}' when 'ADA/USDT' then '{cardano}'
  when 'EUR/USD' then '{eur/usd,euro}' when 'GBP/USD' then '{gbp/usd,sterling,cable}' when 'USD/JPY' then '{usd/jpy,yen}'
  when 'GBP/JPY' then '{gbp/jpy}' when 'AUD/USD' then '{aud/usd,aussie}' when 'USD/CAD' then '{usd/cad,loonie}'
  when 'XAU/USD' then '{gold}' when 'XAG/USD' then '{silver}' when 'USOIL' then '{crude,oil,wti}'
  when 'NVDA' then '{nvidia,nvda}' when 'AAPL' then '{apple,aapl}' when 'TSLA' then '{tesla,tsla}'
  when 'MSFT' then '{microsoft,msft}' when 'AMZN' then '{amazon,amzn}' when 'GOOGL' then '{alphabet,google,googl}'
  when 'META' then '{meta platforms,facebook}' when 'US500' then '{s&p 500,s&p,spx}'
  when 'US30' then '{dow jones,dow}' when 'NAS100' then '{nasdaq}'
  else '{}' end::text[];

insert into sources (name, kind, url, trust_tier, category) values
  ('Cointelegraph', 'rss', 'https://cointelegraph.com/rss', 2, 'Crypto'),
  ('Decrypt', 'rss', 'https://decrypt.co/feed', 2, 'Crypto'),
  ('FXStreet', 'rss', 'https://www.fxstreet.com/rss/news', 2, 'Forex'),
  ('MarketWatch', 'rss', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 2, 'Stocks'),
  ('CNBC', 'rss', 'https://www.cnbc.com/id/10000664/device/rss/rss.html', 2, 'Stocks'),
  ('Investing.com', 'rss', 'https://www.investing.com/rss/news_11.rss', 2, 'Commodities');

create table news_requests (
  request_id bigint primary key,
  source_id uuid not null references sources(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table news_requests enable row level security;
revoke all on news_requests from anon, authenticated;

-- Step 1: ask every active feed for its latest stories.
create function fetch_news() returns void
language plpgsql security definer set search_path = public, extensions, net as $$
declare
  feed record;
  request bigint;
begin
  delete from news_requests where sent_at < now() - interval '1 hour';
  for feed in select id, url from sources where kind = 'rss' and is_active and category is not null loop
    select net.http_get(
      url := feed.url,
      headers := '{"User-Agent": "Mozilla/5.0 (compatible; DoonNews/1.0)"}'::jsonb,
      timeout_milliseconds := 15000
    ) into request;
    insert into news_requests (request_id, source_id) values (request, feed.id);
  end loop;
end $$;

-- Step 2: store what came back, link stories to assets, and tidy old ones away.
create function store_news() returns void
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
      summary := regexp_replace(summary, '<[^>]*>', ' ', 'g');
      summary := regexp_replace(summary, '\s+', ' ', 'g');
      summary := nullif(trim(left(summary, 600)), '');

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

  -- Real stories replace the development samples once any have arrived.
  if exists (select 1 from news_articles where not is_sample) then
    delete from news_articles where is_sample;
  end if;
  delete from news_articles where published_at < now() - interval '14 days';
end $$;

revoke all on function fetch_news() from public, anon, authenticated;
revoke all on function store_news() from public, anon, authenticated;

select cron.schedule('fetch-news', '*/10 * * * *', $$select fetch_news()$$);
select cron.schedule('store-news', '2-59/10 * * * *', $$select store_news()$$);
