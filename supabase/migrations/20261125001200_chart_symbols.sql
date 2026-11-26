-- Candles come from Binance for crypto and from Yahoo for everything else, whichever feed supplies the live price.
-- Yahoo uses its own tickers, so each non-crypto asset records the one to chart.
alter table assets add column chart_symbol text;
update assets set chart_symbol = case symbol
  when 'XAU/USD' then 'GC=F' when 'XAG/USD' then 'SI=F' when 'USOIL' then 'CL=F'
  when 'US500' then '^GSPC' when 'US30' then '^DJI' when 'NAS100' then '^NDX'
  else case when asset_class = 'forex' then replace(symbol, '/', '') || '=X' else symbol end
end
where asset_class <> 'crypto';
