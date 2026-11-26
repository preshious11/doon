-- Popular platforms first, so the Trade button and the onboarding list lead with names people know.
alter table platforms add column sort_order int not null default 999;
update platforms p set sort_order = a.i
from unnest(array['binance','bybit','coinbase','okx','kraken','kucoin','gate','bitget','mexc','htx','bitfinex','bitstamp','gemini','cryptocom',
  'robinhood','webull','fidelity','charlesschwab','trading212','interactivebrokers',
  'metatrader4','metatrader5','tradingview','etoro','ig','oanda','ctrader','xm','exness','pepperstone','fxcm','plus500','capitalcom','deriv']) with ordinality as a(slug, i)
where p.slug = a.slug;
