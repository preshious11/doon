-- The credits page (Profile > About > Data sources). The wording lives here so a credit can change without a release.
-- Nothing here says we have a permission that we do not have: it only names where the data comes from and credits it the way each source asks.
create table data_sources (
  id text primary key,
  sort_order int not null,
  name text not null,
  credit text not null,          -- the line shown under the name
  url text check (url is null or url ~ '^https://'),
  created_at timestamptz not null default now()
);
alter table data_sources enable row level security;
create policy data_sources_read on data_sources for select to authenticated using (true);
revoke all on data_sources from anon, authenticated;
grant select on data_sources to authenticated;

insert into data_sources (id, sort_order, name, credit, url) values
  ('twelvedata', 1, 'Twelve Data', 'Data provided by Twelve Data', 'https://twelvedata.com'),
  ('crypto-exchanges', 2, 'Crypto exchanges', 'Crypto prices come from the public market data of Binance, Bybit and Gate.', null),
  ('alternative-me', 3, 'Alternative.me', 'Bitcoin sentiment: Source: Alternative.me', 'https://alternative.me/crypto/fear-and-greed-index/'),
  ('tradingview', 4, 'TradingView', 'Charts by TradingView', 'https://www.tradingview.com');
