import { ago, assetBySymbol, getSignals, newsForAsset, quoteOf } from './catalogue';
import type { AssetRow } from './store';
import { getAssetProfile, hasAssetProfile, type AssetLink, type AssetStat } from './asset-profiles';
import { includesMarket } from './market-scope';
import { getAssetCatalog, marketLabels } from './search';
import type { Direction, MarketKind, NewsItem, PairIconSpec, Signal, WatchlistItem } from './types';

export type AssetDetail = {
  symbol: string;
  name: string;
  tvSymbol: string;
  about: string;
  stats: AssetStat[];
  links: AssetLink[];
  market: MarketKind;
  marketLabel: string;
  priceNote: string;
  proxyNote: string | null;
  icon?: PairIconSpec;
  price?: string;
  changeLabel?: string;
  direction?: Direction;
  signalStatus?: string;
  sinceEntryLabel?: string;
  resultTone?: 'positive' | 'negative' | 'neutral';
  timeframes: readonly string[];
  signals: Signal[];
  news: NewsItem[];
};

const TIMEFRAMES = ['15m', '1H', '4H', '1D'] as const;

// Streamed prices are live. Scheduled ones say how old the stored price is, so a stale price is never passed off as live.
function priceNote(row: AssetRow): string {
  const observation = quoteOf(row).observedAt;
  const status = row.market_open === false ? 'Market closed' : row.data_unavailable ? 'Market data unavailable' : null;
  const age = observation && row.asset_class === 'crypto' ? 'Last price observed ' + ago(observation) : null;
  return [status, age].filter(Boolean).join(' · ') || (!observation && row.asset_class === 'crypto' ? 'Price unavailable' : '');
}

export function getAssetDetail(symbol: string): AssetDetail | null {
  const asset = getAssetCatalog().find((entry) => entry.symbol === symbol);
  const row = assetBySymbol(symbol);
  if (!asset || !row) return null;

  const signals = getSignals().filter((signal) => signal.pair === symbol);
  const profile = getAssetProfile(asset.symbol, asset.market);
  const isCrypto = row.asset_class === 'crypto';
  const active = signals[0];
  return {
    symbol: asset.symbol,
    name: row.name,
    tvSymbol: row.tv_symbol ?? profile.tvSymbol,
    // Generic placeholder text and a lone chart link say nothing about the asset, so they are left out.
    about: hasAssetProfile(asset.symbol) ? profile.about : '',
    stats: profile.stats,
    links: hasAssetProfile(asset.symbol) ? profile.links : [],
    market: asset.market,
    marketLabel: marketLabels[asset.market],
    priceNote: priceNote(row),
    proxyNote: row.kind === 'proxy' && row.proxy_of ? `ETF proxy for ${row.proxy_of}` : null,
    icon: asset.icon,
    price: asset.price,
    changeLabel: asset.changeLabel,
    direction: asset.direction,
    signalStatus: !isCrypto && active ? `${active.side === 'buy' ? 'Buy' : 'Sell'} · ${active.statusLabel ?? 'Active'}` : undefined,
    sinceEntryLabel: !isCrypto ? active?.sinceEntryLabel : undefined,
    resultTone: !isCrypto ? active?.resultTone : undefined,
    timeframes: TIMEFRAMES,
    signals,
    news: newsForAsset(row.id),
  };
}

// Pass the person's markets to keep the list to what they trade; global search and asset pages leave it out.
export function getWatchlistItems(symbols: readonly string[], markets?: readonly MarketKind[]): WatchlistItem[] {
  const catalog = getAssetCatalog();
  const signals = getSignals();
  const items: WatchlistItem[] = [];
  symbols.forEach((symbol) => {
    const asset = catalog.find((entry) => entry.symbol === symbol);
    if (!asset || !includesMarket(markets, asset.market)) return;
    const active = signals.find((signal) => signal.pair === symbol);
    const isCrypto = asset.market === 'crypto';
    items.push({
      symbol: asset.symbol,
      name: asset.name,
      market: asset.market,
      icon: asset.icon,
      side: active?.side,
      price: asset.price,
      changeLabel: asset.changeLabel,
      direction: asset.direction,
      signalStatus: !isCrypto && active ? `${active.side === 'buy' ? 'Buy' : 'Sell'} · ${active.statusLabel ?? 'Active'}` : undefined,
      sinceEntryLabel: !isCrypto ? active?.sinceEntryLabel : undefined,
      resultTone: !isCrypto ? active?.resultTone : undefined,
      asOf: !isCrypto ? active?.asOf : undefined,
    });
  });
  return items;
}
