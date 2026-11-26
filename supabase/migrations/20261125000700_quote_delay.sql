-- Prices for these assets come from a feed that can run behind the market. The app marks them as delayed.
alter table assets add column quote_delay_minutes int not null default 0;
update assets set quote_delay_minutes = 15 where asset_class in ('stock', 'index');
