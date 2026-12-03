import type { MarketKind } from './types';

export type AssetStat = { label: string; value: string };
export type AssetLink = { label: string; url: string };

export type AssetProfile = {
  name: string;
  tvSymbol: string;
  about: string;
  stats: AssetStat[];
  links: AssetLink[];
};

const tradingViewLink = (tvSymbol: string): AssetLink => ({
  label: 'TradingView page',
  url: `https://www.tradingview.com/symbols/${tvSymbol.replace(':', '-')}/`,
});

const profiles: Record<string, AssetProfile> = {
  'BTC/USDT': {
    name: 'Bitcoin',
    tvSymbol: 'BINANCE:BTCUSDT',
    about:
      'Bitcoin is the first and largest cryptocurrency, launched in 2009. It runs on a public network with no central operator, and its supply is capped at 21 million coins. BTC/USDT shows how many Tether dollars one bitcoin costs.',
    stats: [
      { label: '24h high', value: '$92,480' },
      { label: '24h low', value: '$89,710' },
      { label: '24h volume', value: '$31.2B' },
      { label: 'Market cap', value: '$1.81T' },
      { label: 'Circulating supply', value: '19.8M BTC' },
      { label: 'Max supply', value: '21M BTC' },
    ],
    links: [
      { label: 'Official website', url: 'https://bitcoin.org' },
      { label: 'Whitepaper', url: 'https://bitcoin.org/bitcoin.pdf' },
      { label: 'Block explorer', url: 'https://mempool.space' },
    ],
  },
  'BTC/EUR': {
    name: 'Bitcoin',
    tvSymbol: 'BINANCE:BTCEUR',
    about:
      'Bitcoin is the first and largest cryptocurrency, launched in 2009. BTC/EUR shows how many euros one bitcoin costs.',
    stats: [
      { label: '24h high', value: '€85,300' },
      { label: '24h low', value: '€82,900' },
      { label: '24h volume', value: '€1.9B' },
      { label: 'Circulating supply', value: '19.8M BTC' },
      { label: 'Max supply', value: '21M BTC' },
    ],
    links: [
      { label: 'Official website', url: 'https://bitcoin.org' },
      { label: 'Whitepaper', url: 'https://bitcoin.org/bitcoin.pdf' },
    ],
  },
  'ETH/USDT': {
    name: 'Ethereum',
    tvSymbol: 'BINANCE:ETHUSDT',
    about:
      'Ethereum is a public blockchain that runs smart contracts, small programs that power apps, tokens and stablecoins. Ether (ETH) pays for activity on the network. ETH/USDT shows how many Tether dollars one ether costs.',
    stats: [
      { label: '24h high', value: '$3,198' },
      { label: '24h low', value: '$3,061' },
      { label: '24h volume', value: '$14.6B' },
      { label: 'Market cap', value: '$378B' },
      { label: 'Circulating supply', value: '120.4M ETH' },
    ],
    links: [
      { label: 'Official website', url: 'https://ethereum.org' },
      { label: 'Whitepaper', url: 'https://ethereum.org/en/whitepaper/' },
      { label: 'Block explorer', url: 'https://etherscan.io' },
    ],
  },
  'SOL/USDT': {
    name: 'Solana',
    tvSymbol: 'BINANCE:SOLUSDT',
    about:
      'Solana is a fast public blockchain built for apps and payments. SOL is its native coin, used to pay network fees and for staking. SOL/USDT shows how many Tether dollars one SOL costs.',
    stats: [
      { label: '24h high', value: '$216.80' },
      { label: '24h low', value: '$207.10' },
      { label: '24h volume', value: '$3.4B' },
      { label: 'Market cap', value: '$100B' },
      { label: 'Circulating supply', value: '470M SOL' },
    ],
    links: [
      { label: 'Official website', url: 'https://solana.com' },
      { label: 'Whitepaper', url: 'https://solana.com/solana-whitepaper.pdf' },
      { label: 'Block explorer', url: 'https://explorer.solana.com' },
    ],
  },
  'EUR/USD': {
    name: 'Euro / US dollar',
    tvSymbol: 'FX:EURUSD',
    about:
      'EUR/USD is the most traded currency pair in the world. The price is how many US dollars one euro buys. It moves with interest rate decisions from the European Central Bank and the Federal Reserve, and with economic data from both regions.',
    stats: [
      { label: 'Day high', value: '1.0862' },
      { label: 'Day low', value: '1.0791' },
      { label: 'Previous close', value: '1.0815' },
      { label: 'Typical spread', value: '0.8 pips' },
      { label: 'Average daily range', value: '70 pips' },
    ],
    links: [
      { label: 'European Central Bank', url: 'https://www.ecb.europa.eu' },
      { label: 'US Federal Reserve', url: 'https://www.federalreserve.gov' },
    ],
  },
  'GBP/JPY': {
    name: 'British pound / Japanese yen',
    tvSymbol: 'FX:GBPJPY',
    about:
      'GBP/JPY is the price of one pound in Japanese yen. It is known for large daily moves, which gives traders more room but also more risk. Bank of England and Bank of Japan decisions are its main drivers.',
    stats: [
      { label: 'Day high', value: '193.10' },
      { label: 'Day low', value: '191.62' },
      { label: 'Previous close', value: '193.17' },
      { label: 'Typical spread', value: '2.1 pips' },
      { label: 'Average daily range', value: '130 pips' },
    ],
    links: [
      { label: 'Bank of England', url: 'https://www.bankofengland.co.uk' },
      { label: 'Bank of Japan', url: 'https://www.boj.or.jp/en/' },
    ],
  },
  'XAU/USD': {
    name: 'Gold',
    tvSymbol: 'OANDA:XAUUSD',
    about:
      'XAU/USD is the price of one troy ounce of gold in US dollars. Gold is often held as a store of value, and its price tends to react to interest rates, the dollar and global uncertainty.',
    stats: [
      { label: 'Day high', value: '$2,652.40' },
      { label: 'Day low', value: '$2,618.90' },
      { label: 'Previous close', value: '$2,613.60' },
      { label: 'Typical spread', value: '$0.30' },
      { label: 'Unit', value: '1 troy oz' },
    ],
    links: [
      { label: 'World Gold Council', url: 'https://www.gold.org' },
      { label: 'London Bullion Market Association', url: 'https://www.lbma.org.uk' },
    ],
  },
  'XAG/USD': {
    name: 'Silver',
    tvSymbol: 'OANDA:XAGUSD',
    about:
      'XAG/USD is the price of one troy ounce of silver in US dollars. Silver is both a precious metal and an industrial input, so it reacts to the same forces as gold and to factory demand.',
    stats: [
      { label: 'Day high', value: '$31.60' },
      { label: 'Day low', value: '$30.85' },
      { label: 'Previous close', value: '$31.02' },
      { label: 'Typical spread', value: '$0.03' },
      { label: 'Unit', value: '1 troy oz' },
    ],
    links: [
      { label: 'The Silver Institute', url: 'https://www.silverinstitute.org' },
      { label: 'London Bullion Market Association', url: 'https://www.lbma.org.uk' },
    ],
  },
  NVDA: {
    name: 'NVIDIA Corporation',
    tvSymbol: 'NASDAQ:NVDA',
    about:
      'NVIDIA designs graphics chips and the software around them. Its processors are widely used for gaming, data centres and artificial intelligence. The stock trades on the Nasdaq.',
    stats: [
      { label: 'Open', value: '$139.80' },
      { label: 'Day high', value: '$143.10' },
      { label: 'Day low', value: '$139.20' },
      { label: 'Volume', value: '212M' },
      { label: 'Market cap', value: '$3.5T' },
      { label: 'Exchange', value: 'Nasdaq' },
    ],
    links: [
      { label: 'Official website', url: 'https://www.nvidia.com' },
      { label: 'Investor relations', url: 'https://investor.nvidia.com' },
    ],
  },
  AAPL: {
    name: 'Apple Inc.',
    tvSymbol: 'NASDAQ:AAPL',
    about:
      'Apple makes the iPhone, Mac and iPad, and earns a growing share of its income from services such as the App Store and iCloud. The stock trades on the Nasdaq.',
    stats: [
      { label: 'Open', value: '$226.90' },
      { label: 'Day high', value: '$229.40' },
      { label: 'Day low', value: '$226.20' },
      { label: 'Volume', value: '48M' },
      { label: 'Market cap', value: '$3.4T' },
      { label: 'Exchange', value: 'Nasdaq' },
    ],
    links: [
      { label: 'Official website', url: 'https://www.apple.com' },
      { label: 'Investor relations', url: 'https://investor.apple.com' },
    ],
  },
  'S&P 500': {
    name: 'S&P 500 Index',
    tvSymbol: 'SP:SPX',
    about:
      'The S&P 500 tracks 500 of the largest companies listed in the United States. It is widely used as a gauge of the US stock market. You cannot buy the index itself, but many platforms offer products that follow it.',
    stats: [
      { label: 'Open', value: '5,963.20' },
      { label: 'Day high', value: '5,994.80' },
      { label: 'Day low', value: '5,958.40' },
      { label: 'Previous close', value: '5,962.90' },
      { label: 'Constituents', value: '500' },
    ],
    links: [{ label: 'S&P Dow Jones Indices', url: 'https://www.spglobal.com/spdji/en/indices/equity/sp-500/' }],
  },
  US500: {
    name: 'US 500 Index',
    tvSymbol: 'SP:SPX',
    about:
      'US500 follows the S&P 500, an index of 500 of the largest companies listed in the United States. Brokers often offer it as a contract that tracks the index price.',
    stats: [
      { label: 'Open', value: '6,011.40' },
      { label: 'Day high', value: '6,014.20' },
      { label: 'Day low', value: '5,990.10' },
      { label: 'Previous close', value: '6,011.30' },
      { label: 'Constituents', value: '500' },
    ],
    links: [{ label: 'S&P Dow Jones Indices', url: 'https://www.spglobal.com/spdji/en/indices/equity/sp-500/' }],
  },
};

const marketWord: Record<MarketKind, string> = {
  crypto: 'cryptocurrency',
  forex: 'currency pair',
  commodities: 'commodity',
  stocks: 'stock',
  indices: 'index',
};

// True when we hold a written profile for this asset, as opposed to the generic fallback.
export const hasAssetProfile = (symbol: string) => Object.prototype.hasOwnProperty.call(profiles, symbol);

export function getAssetProfile(symbol: string, market: MarketKind): AssetProfile {
  const known = hasAssetProfile(symbol) ? profiles[symbol] : undefined;
  if (known) return { ...known, links: [...known.links, tradingViewLink(known.tvSymbol)] };
  const tvSymbol = symbol.replace(/[^A-Za-z0-9]/g, '');
  return {
    name: symbol,
    tvSymbol,
    about: `${symbol} is a ${marketWord[market]} covered by Doon. Open the chart for its price history.`,
    stats: [],
    links: [tradingViewLink(tvSymbol)],
  };
}
