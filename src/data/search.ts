import { formatPrice, getActiveSignals, getMarketNews, iconFor, quoteOf } from '@/data/catalogue';
import { store, type AssetRow } from '@/data/store';
import type { Direction, MarketKind, NewsItem, PairIconSpec, Signal } from '@/data/types';

export type SearchAsset = {
  symbol: string;
  // What the row is called. A coin reads as just "BTC" unless the person typed a pair.
  title?: string;
  name?: string;
  market: MarketKind;
  icon?: PairIconSpec;
  price?: string;
  changeLabel?: string;
  direction?: Direction;
};

export type SearchResults = {
  assets: SearchAsset[];
  signals: Signal[];
  news: NewsItem[];
};

const classToKind: Record<AssetRow['asset_class'], MarketKind> = {
  crypto: 'crypto',
  forex: 'forex',
  stock: 'stocks',
  index: 'indices',
  commodity: 'commodities',
};

const matches = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase());

const aliases: Record<string, string> = {
  btc: 'bitcoin',
  eth: 'ethereum',
  xau: 'gold',
  xag: 'silver',
  sol: 'solana',
  eur: 'euro',
  nvda: 'nvidia',
  aapl: 'apple',
};

export const expand = (query: string) => {
  const key = query.toLowerCase();
  return aliases[key] ? [query, aliases[key]] : [query];
};

export function getAssetCatalog(): SearchAsset[] {
  return store.get().assets.map((asset) => {
    const isCrypto = asset.asset_class === 'crypto';
    if (!isCrypto) {
      return {
        symbol: asset.symbol,
        name: asset.name,
        market: classToKind[asset.asset_class],
        icon: iconFor(asset),
      };
    }
    const { price, change } = quoteOf(asset);
    return {
      symbol: asset.symbol,
      name: asset.name,
      market: classToKind[asset.asset_class],
      icon: iconFor(asset),
      price: formatPrice(asset, price),
      changeLabel: `${change >= 0 ? '+' : '-'}${Math.abs(change).toFixed(2)}%`,
      direction: change >= 0 ? 'up' : 'down',
    };
  });
}

// Typing a slash or a quote currency ("btc/", "btcusdt") asks for pairs; otherwise a coin is one result.
const asksForPairs = (text: string) => /[/]|usdt|usdc|busd/i.test(text);

function findAssets(text: string): SearchAsset[] {
  const catalog = getAssetCatalog();
  const rows = store.get().assets;
  const terms = expand(text);
  if (asksForPairs(text)) {
    const wanted = text.replace(/\s/g, '').toLowerCase();
    return catalog.filter((asset) => asset.symbol.replace('/', '').toLowerCase().includes(wanted.replace('/', '')));
  }
  const found: SearchAsset[] = [];
  const seenCoins = new Set<string>();
  catalog.forEach((asset, index) => {
    const row = rows[index];
    const base = asset.symbol.split('/')[0];
    const hit = terms.some((term) =>
      row.asset_class === 'crypto'
        ? matches(base, term) || matches(asset.name ?? '', term)
        : matches(asset.symbol, term) || matches(asset.name ?? '', term),
    );
    if (!hit) return;
    if (row.asset_class !== 'crypto') {
      found.push(asset);
      return;
    }
    // One row per coin. The USDT pair is the one opened when there is a choice.
    if (seenCoins.has(base)) return;
    const preferred = catalog.find((entry, i) => rows[i].asset_class === 'crypto' && entry.symbol === `${base}/USDT`) ?? asset;
    seenCoins.add(base);
    found.push({ ...preferred, title: base });
  });
  return found;
}

export function searchAll(query: string): SearchResults {
  const text = query.trim();
  if (text.length === 0) return { assets: [], signals: [], news: [] };
  return {
    assets: findAssets(text),
    signals: getActiveSignals().filter((signal) => matches(signal.pair, text)),
    news: getMarketNews().filter((item) =>
      expand(text).some((term) => matches(item.headline, term) || matches(item.category, term)),
    ),
  };
}

export const marketLabels: Record<MarketKind, string> = {
  crypto: 'Crypto',
  forex: 'Forex',
  stocks: 'Stocks',
  commodities: 'Commodities',
  indices: 'Indices',
};
