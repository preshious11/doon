-- Where each asset's live price comes from. The app reads these today; the worker will own them in Phase 7.
alter table assets add column quote_provider text check (quote_provider in ('binance', 'yahoo'));
alter table assets add column quote_symbol text;

update assets set quote_provider = 'binance', quote_symbol = lower(replace(symbol, '/', '')) where asset_class = 'crypto';

update assets set quote_provider = 'yahoo', quote_symbol = case symbol
  when 'XAU/USD' then 'GC=F'
  when 'XAG/USD' then 'SI=F'
  when 'USOIL' then 'CL=F'
  when 'US500' then '^GSPC'
  when 'US30' then '^DJI'
  when 'NAS100' then '^NDX'
  else case when asset_class = 'forex' then replace(symbol, '/', '') || '=X' else symbol end
end
where asset_class <> 'crypto';
