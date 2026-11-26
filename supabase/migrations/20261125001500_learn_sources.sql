-- Lessons come from respected trading-education sites. Doon keeps the title, a short description and a link;
-- the full lesson is read on the publisher's site. Each lesson has one experience level and the app only
-- shows a person the lessons for their own level.
alter table lessons add column url text;
alter table lessons add column source_name text;
alter table lessons add column curated boolean not null default false;
create unique index lessons_url on lessons (url);

-- The lessons written for development are replaced by the sources below.
delete from lessons;

-- Hand-picked evergreen lessons with the level they suit.
insert into lessons (title, level, category, body, url, source_name, curated, sort_order, published_at) values
  ('Blockchain and crypto 101: a guide for beginners', 'starting', 'Basics',
   'Binance Academy''s starting point for newcomers, with short explainers on how blockchains and crypto work.',
   'https://academy.binance.com/en/start-here', 'Binance Academy', true, 0, now()),
  ('What is technical analysis?', 'starting', 'Charts',
   'How traders read price charts and indicators, and what technical analysis can and cannot tell you.',
   'https://academy.binance.com/en/articles/what-is-technical-analysis', 'Binance Academy', true, 1, now()),
  ('What are stop-loss and take-profit levels, and how to calculate them', 'starting', 'Risk',
   'How stop-loss and take-profit orders close a trade for you, and how they set a trade''s risk to reward.',
   'https://academy.binance.com/en/articles/what-are-stop-loss-and-take-profit-levels-and-how-to-calculate-them', 'Binance Academy', true, 2, now()),
  ('School of Pipsology: Elementary', 'starting', 'Basics',
   'BabyPips'' free course for new traders, opening with support and resistance levels.',
   'https://www.babypips.com/learn/forex/elementary', 'BabyPips', true, 3, now()),
  ('A beginner''s guide to day trading cryptocurrency', 'starting', 'Strategy',
   'What day trading involves in crypto markets and what a beginner should understand first.',
   'https://academy.binance.com/en/articles/a-beginners-guide-to-day-trading-cryptocurrency', 'Binance Academy', true, 4, now()),

  ('How to read the most popular candlestick patterns', 'consistent', 'Charts',
   'How candle bodies are read, and why patterns work best alongside indicators such as RSI and MACD.',
   'https://academy.binance.com/en/articles/how-to-read-the-most-popular-crypto-candlestick-patterns', 'Binance Academy', true, 10, now()),
  ('5 essential indicators used in technical analysis', 'consistent', 'Indicators',
   'A tour of moving averages, RSI, MACD and other indicators, and what each one measures.',
   'https://academy.binance.com/en/articles/5-essential-indicators-used-in-technical-analysis', 'Binance Academy', true, 11, now()),
  ('What is swing trading?', 'consistent', 'Strategy',
   'Holding trades for days or weeks to capture a larger move, and how that differs from day trading.',
   'https://academy.binance.com/en/articles/a-beginners-guide-to-swing-trading-cryptocurrency', 'Binance Academy', true, 12, now()),
  ('School of Pipsology: Undergraduate, Freshman', 'consistent', 'Charts',
   'The next BabyPips course, building on the basics with chart-reading and trading tools.',
   'https://www.babypips.com/learn/forex/undergraduate-freshman', 'BabyPips', true, 13, now()),

  ('5 exit strategies for traders', 'experienced', 'Strategy',
   'Five ways to decide when to leave a trade, so profits are taken and losses stay contained.',
   'https://academy.binance.com/en/articles/5-exit-strategies-for-traders', 'Binance Academy', true, 20, now()),
  ('School of Pipsology: Undergraduate, Junior', 'experienced', 'Strategy',
   'BabyPips'' intermediate course, for traders who already know the basics of reading a chart.',
   'https://www.babypips.com/learn/forex/undergraduate-junior', 'BabyPips', true, 21, now()),

  ('School of Pipsology: Undergraduate, Senior', 'expert', 'Risk',
   'BabyPips'' advanced course on risk management, leverage, position sizing and stop-loss placement. Premium content.',
   'https://www.babypips.com/learn/forex/undergraduate-senior', 'BabyPips', true, 30, now());

-- Decide the level of a fresh article from its words. Anything unclear is treated as middle level.
create function lesson_level(text_in text) returns text language sql immutable as $$
  select case
    when text_in ~* '(prop firm|funded|drawdown|backtest|options|futures|hedg|correlation|kelly|sharpe|elliott|algorithm|pine script|order flow|derivative|market wizard|volatility|lot size|margin)' then 'expert'
    when text_in ~* '(strateg|indicator|macd|fibonacci|bollinger|divergence|risk.reward|position siz|breakout|price action|pattern|williams|stochastic|gold|nasdaq|trader|psychology|bias)' then 'experienced'
    when text_in ~* '(beginner|basics|what is|what are|introduction|getting started|for dummies|how to start|first trade|metatrader|mt4|mt5|trading hours|explained)' then 'starting'
    else 'consistent'
  end
$$;

insert into sources (name, kind, url, trust_tier, category) values
  ('BabyPips', 'rss', 'https://www.babypips.com/feed.rss', 2, 'Learn');

-- Same fetch and store steps as the news, with education feeds saved as lessons.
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

      if feed_category = 'Learn' then
        -- BabyPips mixes news and analysis into its feed; only its trading-education posts are lessons.
        continue when link not like '%/trading/%' or headline ~* '(analysis for|chart art|ta alert|premium strategy|fx watch|event guide|recap)';
        insert into lessons (title, level, category, body, url, source_name, cover_url, published_at, curated, sort_order)
        values (headline, lesson_level(headline || ' ' || coalesce(summary, '')), 'Article', coalesce(summary, headline), link,
                feed_name, picture, least(published, now()), false, 100)
        on conflict (url) do nothing;
        continue;
      end if;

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
  delete from lessons where not curated and published_at < now() - interval '90 days';
end $$;

revoke all on function store_news() from public, anon, authenticated;
select fetch_news();
