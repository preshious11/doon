-- The renamed ETF proxies still held the index, silver and oil prices they used to track. Clear them so no wrong price
-- is shown; the first ETF candle from the ingestion job replaces them.
update latest_prices set price = 0, change_24h_pct = 0, is_sample = true
where asset_id in (select id from assets where kind = 'proxy');
