import { ago, assetBySymbol, getSignals, newsForAsset } from './catalogue';
import { storedAtOf } from './live';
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
  timeframes: readonly string[];
  signals: Signal[];
  news: NewsItem[];
};

const TIMEFRAMES = ['15m', '1H', '4H', '1D'] as const;

// Streamed prices are live. Scheduled ones say how old the stored price is, so a stale price is never passed off as live.
function priceNote(row: AssetRow): string {
  if (row.quote_provider === 'twelvedata') {
    const stored = row.latest_prices?.fetched_at ? new Date(row.latest_prices.fetched_at).getTime() : 0;
    const latest = Math.max(stored, storedAtOf(row.quote_symbol ?? row.symbol) ?? 0, storedAtOf(row.symbol) ?? 0);
    return latest ? `Updated ${ago(new Date(latest).toISOString())}` : 'Price not yet updated';
  }
  return row.quote_delay_minutes > 0 ? `Delayed ${row.quote_delay_minutes} min` : 'Live';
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
    priceNote: isCrypto ? priceNote(row) : (active?.asOf ? `as of ${active.asOf}` : ''),
    proxyNote: row.kind === 'proxy' && row.proxy_of ? `ETF proxy for ${row.proxy_of}` : null,
    icon: asset.icon,
    price: isCrypto ? asset.price : undefined,
    changeLabel: isCrypto ? asset.changeLabel : undefined,
    direction: isCrypto ? asset.direction : active?.direction,
    signalStatus: !isCrypto && active ? `${active.side === 'buy' ? 'Buy' : 'Sell'} · ${active.statusLabel ?? 'Active'}` : undefined,
    sinceEntryLabel: !isCrypto ? active?.sinceEntryLabel : undefined,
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
      price: isCrypto ? asset.price : undefined,
      changeLabel: isCrypto ? asset.changeLabel : undefined,
      direction: isCrypto ? asset.direction : active?.direction,
      signalStatus: !isCrypto && active ? `${active.side === 'buy' ? 'Buy' : 'Sell'} · ${active.statusLabel ?? 'Active'}` : undefined,
      sinceEntryLabel: !isCrypto ? active?.sinceEntryLabel : undefined,
      asOf: !isCrypto ? active?.asOf : undefined,
    });
  });
  return items;
}
