-- The unofficial Yahoo feed is gone. Every asset is priced from Binance (crypto, streamed to the app) or from
-- Twelve Data candles (everything else, used for calculation only).
update assets set quote_provider = 'twelvedata' where quote_provider = 'yahoo';
alter table assets drop constraint assets_quote_provider_check;
alter table assets add constraint assets_quote_provider_check check (quote_provider in ('binance', 'twelvedata'));
