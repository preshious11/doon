-- Columns the app needs to show catalogue, signals, news and lessons.
alter table assets add column featured_rank int;
alter table assets add column currency_symbol text;
alter table assets add column tv_symbol text;
alter table platforms add column url text;
alter table platforms add column app_url text;
alter table platforms add column markets asset_class[] not null default '{}';
alter table latest_prices add column is_sample boolean not null default false;
alter table signals add column is_sample boolean not null default false;
alter table signals add column result_r numeric(6, 2);
alter table news_articles add column is_sample boolean not null default false;
alter table news_articles add column source_name text;
alter table news_articles add column paragraphs text[] not null default '{}';
alter table market_alerts add column is_sample boolean not null default false;
alter table market_alerts add column body text;
alter table lessons add column sections jsonb not null default '[]';
alter table lessons add column sort_order int not null default 0;
