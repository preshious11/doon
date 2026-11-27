-- Seed comprehensive global multi-asset coverage across crypto, forex, stocks, indices, and commodities.
-- Idempotent: existing assets are untouched.

INSERT INTO public.assets (
  symbol,
  name,
  asset_class,
  price_decimals,
  shows_currency_symbol,
  currency_symbol,
  quote_provider,
  quote_symbol,
  quote_delay_minutes,
  kind,
  is_active
)
VALUES
  -- Crypto (FreeCryptoAPI / Binance / Bybit)
  ('BTC/USDT', 'Bitcoin', 'crypto', 2, true, '$', 'binance', 'BTCUSDT', 0, 'spot', true),
  ('ETH/USDT', 'Ethereum', 'crypto', 2, true, '$', 'binance', 'ETHUSDT', 0, 'spot', true),
  ('SOL/USDT', 'Solana', 'crypto', 2, true, '$', 'binance', 'SOLUSDT', 0, 'spot', true),
  ('BNB/USDT', 'BNB', 'crypto', 2, true, '$', 'binance', 'BNBUSDT', 0, 'spot', true),
  ('XRP/USDT', 'XRP', 'crypto', 4, true, '$', 'binance', 'XRPUSDT', 0, 'spot', true),
  ('ADA/USDT', 'Cardano', 'crypto', 4, true, '$', 'binance', 'ADAUSDT', 0, 'spot', true),
  ('DOGE/USDT', 'Dogecoin', 'crypto', 5, true, '$', 'binance', 'DOGEUSDT', 0, 'spot', true),
  ('AVAX/USDT', 'Avalanche', 'crypto', 2, true, '$', 'binance', 'AVAXUSDT', 0, 'spot', true),
  ('DOT/USDT', 'Polkadot', 'crypto', 3, true, '$', 'binance', 'DOTUSDT', 0, 'spot', true),
  ('MATIC/USDT', 'Polygon', 'crypto', 4, true, '$', 'binance', 'MATICUSDT', 0, 'spot', true),
  ('NEAR/USDT', 'NEAR Protocol', 'crypto', 3, true, '$', 'binance', 'NEARUSDT', 0, 'spot', true),
  ('LINK/USDT', 'Chainlink', 'crypto', 3, true, '$', 'binance', 'LINKUSDT', 0, 'spot', true),
  ('UNI/USDT', 'Uniswap', 'crypto', 3, true, '$', 'binance', 'UNIUSDT', 0, 'spot', true),
  ('LTC/USDT', 'Litecoin', 'crypto', 2, true, '$', 'binance', 'LTCUSDT', 0, 'spot', true),
  ('ATOM/USDT', 'Cosmos', 'crypto', 3, true, '$', 'binance', 'ATOMUSDT', 0, 'spot', true),
  ('ARB/USDT', 'Arbitrum', 'crypto', 4, true, '$', 'binance', 'ARBUSDT', 0, 'spot', true),
  ('OP/USDT', 'Optimism', 'crypto', 4, true, '$', 'binance', 'OPUSDT', 0, 'spot', true),
  ('APT/USDT', 'Aptos', 'crypto', 3, true, '$', 'binance', 'APTUSDT', 0, 'spot', true),
  ('SUI/USDT', 'Sui', 'crypto', 4, true, '$', 'binance', 'SUIUSDT', 0, 'spot', true),
  ('FIL/USDT', 'Filecoin', 'crypto', 3, true, '$', 'binance', 'FILUSDT', 0, 'spot', true),
  ('ICP/USDT', 'Internet Computer', 'crypto', 3, true, '$', 'binance', 'ICPUSDT', 0, 'spot', true),
  ('INJ/USDT', 'Injective', 'crypto', 3, true, '$', 'binance', 'INJUSDT', 0, 'spot', true),
  ('RENDER/USDT', 'Render', 'crypto', 3, true, '$', 'binance', 'RENDERUSDT', 0, 'spot', true),
  ('FET/USDT', 'Fetch.ai', 'crypto', 4, true, '$', 'binance', 'FETUSDT', 0, 'spot', true),
  ('TON/USDT', 'Toncoin', 'crypto', 3, true, '$', 'binance', 'TONUSDT', 0, 'spot', true),
  ('XLM/USDT', 'Stellar', 'crypto', 5, true, '$', 'binance', 'XLMUSDT', 0, 'spot', true),
  ('AAVE/USDT', 'Aave', 'crypto', 2, true, '$', 'binance', 'AAVEUSDT', 0, 'spot', true),
  ('TRX/USDT', 'TRON', 'crypto', 5, true, '$', 'binance', 'TRXUSDT', 0, 'spot', true),

  -- Forex (Finnhub / Twelve Data)
  ('EUR/USD', 'Euro / US Dollar', 'forex', 5, false, null, 'twelvedata', 'EUR/USD', 15, 'spot', true),
  ('GBP/USD', 'British Pound / US Dollar', 'forex', 5, false, null, 'twelvedata', 'GBP/USD', 15, 'spot', true),
  ('USD/JPY', 'US Dollar / Japanese Yen', 'forex', 3, false, null, 'twelvedata', 'USD/JPY', 15, 'spot', true),
  ('AUD/USD', 'Australian Dollar / US Dollar', 'forex', 5, false, null, 'twelvedata', 'AUD/USD', 15, 'spot', true),
  ('USD/CAD', 'US Dollar / Canadian Dollar', 'forex', 5, false, null, 'twelvedata', 'USD/CAD', 15, 'spot', true),
  ('USD/CHF', 'US Dollar / Swiss Franc', 'forex', 5, false, null, 'twelvedata', 'USD/CHF', 15, 'spot', true),
  ('NZD/USD', 'New Zealand Dollar / US Dollar', 'forex', 5, false, null, 'twelvedata', 'NZD/USD', 15, 'spot', true),
  ('EUR/GBP', 'Euro / British Pound', 'forex', 5, false, null, 'twelvedata', 'EUR/GBP', 15, 'spot', true),
  ('EUR/JPY', 'Euro / Japanese Yen', 'forex', 3, false, null, 'twelvedata', 'EUR/JPY', 15, 'spot', true),
  ('GBP/JPY', 'British Pound / Japanese Yen', 'forex', 3, false, null, 'twelvedata', 'GBP/JPY', 15, 'spot', true),

  -- Stocks (Finnhub / Twelve Data)
  ('AAPL', 'Apple Inc.', 'stock', 2, true, '$', 'twelvedata', 'AAPL', 15, 'spot', true),
  ('MSFT', 'Microsoft Corp.', 'stock', 2, true, '$', 'twelvedata', 'MSFT', 15, 'spot', true),
  ('NVDA', 'NVIDIA Corp.', 'stock', 2, true, '$', 'twelvedata', 'NVDA', 15, 'spot', true),
  ('GOOGL', 'Alphabet Inc.', 'stock', 2, true, '$', 'twelvedata', 'GOOGL', 15, 'spot', true),
  ('AMZN', 'Amazon.com Inc.', 'stock', 2, true, '$', 'twelvedata', 'AMZN', 15, 'spot', true),
  ('META', 'Meta Platforms Inc.', 'stock', 2, true, '$', 'twelvedata', 'META', 15, 'spot', true),
  ('TSLA', 'Tesla Inc.', 'stock', 2, true, '$', 'twelvedata', 'TSLA', 15, 'spot', true),
  ('NFLX', 'Netflix Inc.', 'stock', 2, true, '$', 'twelvedata', 'NFLX', 15, 'spot', true),
  ('AMD', 'Advanced Micro Devices', 'stock', 2, true, '$', 'twelvedata', 'AMD', 15, 'spot', true),
  ('JPM', 'JPMorgan Chase & Co.', 'stock', 2, true, '$', 'twelvedata', 'JPM', 15, 'spot', true),
  ('V', 'Visa Inc.', 'stock', 2, true, '$', 'twelvedata', 'V', 15, 'spot', true),
  ('DIS', 'Walt Disney Co.', 'stock', 2, true, '$', 'twelvedata', 'DIS', 15, 'spot', true),

  -- Indices (ETF Proxies via Finnhub / Twelve Data)
  ('SPY', 'S&P 500 ETF', 'index', 2, true, '$', 'twelvedata', 'SPY', 15, 'proxy', true),
  ('QQQ', 'Nasdaq 100 ETF', 'index', 2, true, '$', 'twelvedata', 'QQQ', 15, 'proxy', true),
  ('DIA', 'Dow Jones ETF', 'index', 2, true, '$', 'twelvedata', 'DIA', 15, 'proxy', true),
  ('IWM', 'Russell 2000 ETF', 'index', 2, true, '$', 'twelvedata', 'IWM', 15, 'proxy', true),
  ('EWU', 'FTSE 100 ETF', 'index', 2, true, '$', 'twelvedata', 'EWU', 15, 'proxy', true),
  ('EWG', 'DAX Germany ETF', 'index', 2, true, '$', 'twelvedata', 'EWG', 15, 'proxy', true),
  ('EWJ', 'Nikkei 225 Japan ETF', 'index', 2, true, '$', 'twelvedata', 'EWJ', 15, 'proxy', true),

  -- Commodities (Alpha Vantage / Twelve Data)
  ('XAU/USD', 'Gold', 'commodity', 2, true, '$', 'twelvedata', 'XAU/USD', 60, 'spot', true),
  ('XAG/USD', 'Silver', 'commodity', 3, true, '$', 'twelvedata', 'XAG/USD', 60, 'spot', true),
  ('WTI/USD', 'WTI Crude Oil', 'commodity', 2, true, '$', 'twelvedata', 'WTI/USD', 60, 'spot', true),
  ('BRENT/USD', 'Brent Crude Oil', 'commodity', 2, true, '$', 'twelvedata', 'BRENT/USD', 60, 'spot', true),
  ('NG/USD', 'Natural Gas', 'commodity', 3, true, '$', 'twelvedata', 'NG/USD', 60, 'spot', true),
  ('HG/USD', 'Copper', 'commodity', 3, true, '$', 'twelvedata', 'HG/USD', 60, 'spot', true)
ON CONFLICT (symbol) DO NOTHING;
