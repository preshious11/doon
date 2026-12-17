import { coinColors } from '@/theme/coin-colors';
import { visibleCloseText } from '@/lib/close-line';
import { copy } from '@/lib/copy';
import { entryExpired as isEntryExpired, entryValidUntil } from '@/lib/entry-window';
import { alertStatesNonCryptoMove, showsMarketPrice } from '@/lib/price-visibility';
import { contentMarkets, includesContent, includesMarket } from './market-scope';
import { liveQuote } from './live';
import { logoPlates } from './logo-plates';
import { logos } from './logos';
import { prefs } from './prefs';
import { store, type AssetRow, type SignalMarkRow, type SignalRow } from './store';
import { lessonRank } from './market-pills';
import { tradeResult } from './trade-result';
import type {
  ClosedSignal,
  CoinLeg,
  Direction,
  ExplanationData,
  Lesson,
  MarketAlert,
  MarketKind,
  MarketQuote,
  MarketSummary,
  NewsItem,
  PairIconSpec,
  RecentSearch,
  RecordSummary,
  Signal,
  SignalLevel,
  StatsPeriod,
} from './types';

const kindOf: Record<AssetRow['asset_class'], MarketKind> = {
  crypto: 'crypto',
  forex: 'forex',
  stock: 'stocks',
  index: 'indices',
  commodity: 'commodities',
};

export const classOf: Record<MarketKind, AssetRow['asset_class']> = {
  crypto: 'crypto',
  forex: 'forex',
  stocks: 'stock',
  indices: 'index',
  commodities: 'commodity',
};

// Brand colours of the currency discs. They are coin identities, not interface colours.
const discs: Record<string, CoinLeg> = {
  USD: { char: '$', color: coinColors.USD },
  EUR: { char: '€', color: coinColors.EUR },
  GBP: { char: '£', color: coinColors.GBP },
  JPY: { char: '¥', color: coinColors.JPY },
  AUD: { char: 'A$', color: coinColors.AUD, fontSize: 8 },
  CAD: { char: 'C$', color: coinColors.CAD, fontSize: 8 },
  XAU: { char: 'Au', color: coinColors.XAU, fontSize: 9 },
  XAG: { char: 'Ag', color: coinColors.XAG, fontSize: 9 },
  USOIL: { char: 'Oil', color: coinColors.USOIL, fontSize: 8 },
};
const indexColour = coinColors.index;

function logoLeg(key: string, fallback: CoinLeg): CoinLeg {
  const logo = logos[key];
  return logo ? { ...fallback, logo, plate: logoPlates[key] } : fallback;
}

export function iconFor(asset: AssetRow): PairIconSpec {
  const [base = '', quote = ''] = asset.symbol.split('/');
  if (asset.asset_class === 'crypto') {
    const a = logoLeg(`crypto/${base.toLowerCase()}`, { char: base[0], color: coinColors.fallback });
    const b = logoLeg(`crypto/${quote.toLowerCase()}`, { char: quote[0], color: coinColors.quote });
    return { kind: 'coins', legs: [b, a] };
  }
  if (asset.asset_class === 'forex') {
    return { kind: 'coins', legs: [discs[quote] ?? { char: quote[0], color: indexColour }, discs[base] ?? { char: base[0], color: indexColour }] };
  }
  if (asset.asset_class === 'commodity') {
    return { kind: 'coins', legs: [discs.USD, discs[base] ?? { char: base[0], color: indexColour }] };
  }
  if (asset.asset_class === 'stock') {
    return { kind: 'coins', legs: [logoLeg(`stocks/${asset.symbol.toLowerCase()}`, { char: asset.symbol[0], color: indexColour })] };
  }
  return { kind: 'coins', legs: [{ char: asset.symbol.replace(/\d+/, '').slice(0, 3) || asset.symbol.slice(0, 3), color: indexColour, fontSize: 7 }] };
}

export function formatNumber(value: number, decimals: number): string {
  const [whole, fraction] = value.toFixed(decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction}` : grouped;
}

export function formatPrice(asset: AssetRow, value: number, withSymbol = true): string {
  // No price yet (for example an ETF proxy before its first candle): say so instead of showing zero.
  if (!Number.isFinite(value) || value <= 0) return '—';
  const text = formatNumber(value, asset.price_decimals);
  return withSymbol && asset.shows_currency_symbol && asset.currency_symbol ? `${asset.currency_symbol}${text}` : text;
}

// The live price when the feed has one, otherwise the last stored price.
export function quoteOf(asset: AssetRow): { price: number; change: number; observedAt: string | null } {
  const stored = asset.latest_prices;
  const streamed = liveQuote(asset.symbol);
  const observedAt = !stored?.is_sample && stored?.observed_at && Number.isFinite(Date.parse(stored.observed_at))
    ? stored.observed_at : null;
  if (streamed && (!observedAt || Date.parse(streamed.observedAt) >= Date.parse(observedAt))) return streamed;
  return observedAt
    ? { price: Number(stored?.price), change: Number(stored?.change_24h_pct ?? 0), observedAt }
    : { price: 0, change: 0, observedAt: null };
}

export function marketSession(kind: MarketKind): boolean | undefined {
  const assets = store.get().assets.filter((asset) => asset.asset_class === classOf[kind]);
  if (assets.some((asset) => asset.market_open === true)) return true;
  if (assets.length && assets.every((asset) => asset.market_open === false)) return false;
}

function changeOf(asset: AssetRow): { label: string; direction: Direction } {
  const change = quoteOf(asset).change;
  return { label: `${change >= 0 ? '+' : '-'}${Math.abs(change).toFixed(2)}%`, direction: change >= 0 ? 'up' : 'down' };
}

function assetById(id: string): AssetRow | undefined {
  return store.get().assets.find((asset) => asset.id === id);
}

export function assetBySymbol(symbol: string): AssetRow | undefined {
  return store.get().assets.find((asset) => asset.symbol === symbol);
}

export function ago(iso: string): string {
  const elapsed = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(elapsed)) return '';
  const minutes = Math.max(1, Math.round(elapsed / 60000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'min' : 'mins'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

const timeframeLabel = { '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D' } as const;

export function timeframeOf(row: SignalRow): string {
  return timeframeLabel[row.timeframe] ?? row.timeframe;
}

function signalStatusLabel(status: SignalRow['status']): string {
  if (status === 'tp2_hit') return 'TP2 hit';
  if (status === 'tp1_hit') return 'TP1 hit';
  return 'Active';
}

function quote(asset: AssetRow): MarketQuote {
  const change = changeOf(asset);
  return {
    symbol: asset.symbol,
    name: asset.name,
    market: kindOf[asset.asset_class],
    price: showsMarketPrice(asset.asset_class) ? formatPrice(asset, quoteOf(asset).price) : '',
    changeLabel: showsMarketPrice(asset.asset_class) && quoteOf(asset).price > 0 ? change.label : undefined,
    direction: change.direction,
    asOf: observationLabel(quoteOf(asset).observedAt),
  };
}

export function getTopMarkets(markets?: readonly MarketKind[]): MarketQuote[] {
  return store
    .get()
    .assets.filter((asset) => asset.featured_rank !== null && showsMarketPrice(asset.asset_class) && includesMarket(markets, kindOf[asset.asset_class]))
    .sort((a, b) => (a.featured_rank ?? 0) - (b.featured_rank ?? 0))
    .map(quote);
}

const OPEN: SignalRow['status'][] = ['active', 'tp1_hit', 'tp2_hit'];

export function observationLabel(observedAt?: string | null): string | undefined {
  return observedAt ? ago(observedAt) : undefined;
}

let marksCache: { source: unknown; map: Map<string, SignalMarkRow> } | null = null;
function marksById(): Map<string, SignalMarkRow> {
  const source = store.get().marks;
  if (marksCache?.source !== source) marksCache = { source, map: new Map(source.filter((mark) => mark.observed_at).map((mark) => [mark.signal_id, mark])) };
  return marksCache.map;
}

function toSignal(row: SignalRow): Signal | null {
  const asset = assetById(row.asset_id);
  if (!asset) return null;
  const isCrypto = asset.asset_class === 'crypto';
  const quote = quoteOf(asset);
  const price = quote.price;
  const fmt = (value: number | null) => (value === null ? '-' : formatPrice(asset, value));
  const reached = row.status === 'tp2_hit' ? 2 : row.status === 'tp1_hit' ? 1 : 0;
  const levels: SignalLevel[] = [
    { label: 'Entry', value: fmt(row.entry_price) },
    { label: 'SL', value: fmt(row.stop_loss) },
    { label: 'TP 1', value: fmt(row.tp1), hit: reached >= 1 || undefined },
    { label: 'TP 2', value: fmt(row.tp2), upcoming: reached < 1 || undefined, hit: reached >= 2 || undefined },
    { label: 'TP 3', value: fmt(row.tp3), upcoming: true },
  ];
  const target = reached === 0 ? row.tp1 : reached === 1 ? (row.tp2 ?? row.tp1) : (row.tp3 ?? row.tp1);
  // Use the observation that supplies the progress price, separately from the headline quote.
  const mark = marksById().get(row.id);
  // Until price has reached the entry there is no trade, so no profit, loss or progress is shown.
  const waiting = reached === 0 && !row.entry_reached_at;
  const entryExpired = waiting && isEntryExpired(row.published_at, row.timeframe);
  const validUntil = entryValidUntil(row.published_at, row.timeframe)?.toISOString();
  const result = waiting ? null : tradeResult({ side: row.direction, entry: row.entry_price, stop: row.stop_loss, target, current: mark ? Number(mark.price) : (price > 0 ? price : null) });
  return {
    id: row.id,
    pair: asset.symbol,
    market: kindOf[asset.asset_class],
    icon: iconFor(asset),
    side: row.direction,
    postedAgo: ago(row.published_at),
    isCrypto,
    // A current price only for crypto; other markets show the signal's status instead (see price-visibility.ts).
    price: isCrypto ? formatPrice(asset, price) : undefined,
    statusLabel: entryExpired ? copy('signal.noLongerValid') : waiting ? 'Waiting for entry' : signalStatusLabel(row.status),
    waiting,
    entryExpired,
    validUntil,
    sinceEntryLabel: result ? result.label : undefined,
    resultTone: result?.tone,
    resultPct: result?.pct,
    proxyNote: asset.kind === 'proxy' && asset.proxy_of ? `ETF proxy for ${asset.proxy_of}` : undefined,
    levels,
    progressPct: result?.progressPct ?? 0,
    progressTone: result?.progressTone ?? 'neutral',
    progressTarget: result?.progressToward === 'stop' ? 'the stop' : `TP ${reached + 1}`,
    timeframe: timeframeOf(row),
    numbers: { entry: row.entry_price, sl: row.stop_loss, tp1: row.tp1, tp2: row.tp2, tp3: row.tp3 },
    reason: row.reason ?? undefined,
    explanation: explanationOf(row),
    isSample: row.is_sample,
    asOf: result ? observationLabel(mark?.observed_at ?? quote.observedAt) : undefined,
    priceAsOf: isCrypto ? observationLabel(quote.observedAt) : undefined,
    marketDataPending: Boolean(row.market_data_pending_reason),
  };
}

// Real and sample signals never share a list. Samples are off by default and impossible in release builds.
const SHOW_SAMPLES = typeof __DEV__ !== 'undefined' && __DEV__ && process.env.EXPO_PUBLIC_SHOW_SAMPLES === '1';
// Publisher images follow a switch stored in the backend (app_flags.publisher_images_enabled), so they can be turned off without a release.
const showPublisherImages = () => store.get().flags.find((flag) => flag.key === 'publisher_images_enabled')?.value !== 'false';
function visibleSignals(): SignalRow[] {
  const all = store.get().signals;
  const real = all.filter((row) => !row.is_sample);
  if (real.length > 0) return real;
  return SHOW_SAMPLES ? all : [];
}

function openRows(): SignalRow[] {
  return visibleSignals().filter((row) => OPEN.includes(row.status));
}

export function getSignals(market?: MarketKind, markets?: readonly MarketKind[]): Signal[] {
  const list = openRows()
    .filter((row) => {
      const asset = assetById(row.asset_id);
      return asset && includesMarket(markets, kindOf[asset.asset_class]);
    })
    .map(toSignal)
    .filter((signal): signal is Signal => signal !== null);
  return market ? list.filter((signal) => signal.market === market) : list;
}

export function getActiveSignals(markets?: readonly MarketKind[]): Signal[] {
  return getSignals(undefined, markets).slice(0, 3);
}

export function getMarketAlert(userMarkets: readonly MarketKind[] = [], watchlistSymbols: readonly string[] = []): MarketAlert | null {
  const now = Date.now();
  const active = store.get().alerts.filter(
    (a) =>
      !a.is_internal &&
      !alertStatesNonCryptoMove(a) &&
      includesContent(userMarkets, a.asset_class ? [kindOf[a.asset_class]] : a.affected_classes?.map((c) => kindOf[c]) ?? contentMarkets(a.headline)) &&
      (!a.is_sample || SHOW_SAMPLES) &&
      (!a.expires_at || new Date(a.expires_at).getTime() > now),
  );
  if (active.length === 0) return null;
  const userClasses = new Set(userMarkets.map((m) => classOf[m]));
  const watchedIds = new Set(
    store.get().assets.filter((a) => watchlistSymbols.includes(a.symbol)).map((a) => a.id),
  );
  const row =
    active.find(
      (a) =>
        (a.asset_id && watchedIds.has(a.asset_id)) ||
        (a.affected_classes?.some((c) => userClasses.has(c)) ?? false) ||
        (a.asset_class ? userClasses.has(a.asset_class) : false),
    ) ?? active[0];
  if (!row) return null;
  const assetSymbol = row.asset_id ? assetById(row.asset_id)?.symbol : undefined;
  return {
    id: row.id,
    postedAgo: ago(row.created_at),
    headline: row.headline,
    body: row.body ?? '',
    articleId: row.article_id ?? undefined,
    signalId: row.signal_id ?? undefined,
    assetSymbol,
  };
}

export function getRecentSearches(): RecentSearch[] {
  return [];
}

// Only the markets the person chose, in the order they chose them.
export function getMarketSummaries(markets?: readonly MarketKind[]): MarketSummary[] {
  const open = getSignals(undefined, markets);
  const labels: Record<MarketKind, string> = { crypto: 'Crypto', forex: 'Forex', stocks: 'Stocks', indices: 'Indices', commodities: 'Commodities' };
  const shown = markets ?? (Object.keys(labels) as MarketKind[]);
  return shown.map((market) => ({ market, label: labels[market], activeSignals: open.filter((signal) => signal.market === market).length }));
}

export function newsMatchesMarkets(row: (ReturnType<typeof store.get>['news'])[number], markets?: readonly MarketKind[]): boolean {
  const categoryMarkets = contentMarkets(row.category ?? '');
  const linkedMarkets = row.news_article_assets.flatMap((link) => {
    const asset = assetById(link.asset_id);
    return asset ? [kindOf[asset.asset_class]] : [];
  });
  const relevant = categoryMarkets.length ? categoryMarkets : linkedMarkets.length ? linkedMarkets : contentMarkets(`${row.title} ${row.summary ?? ''} ${row.source_name ?? ''} ${row.url}`);
  return includesContent(markets, relevant);
}

export function getMarketNews(markets?: readonly MarketKind[]): NewsItem[] {
  return store.get().news.filter((row) => newsMatchesMarkets(row, markets)).map((row) => ({
    id: row.id,
    category: row.category ?? 'Markets',
    source: row.source_name ?? 'News',
    postedAgo: ago(row.published_at),
    headline: row.title,
    image: showPublisherImages() ? row.image_url : null,
    summary: row.summary ?? undefined,
    url: row.url,
  }));
}

export function getNewsRow(id: string) {
  return store.get().news.find((row) => row.id === id);
}

export function newsForAsset(assetId: string): NewsItem[] {
  const ids = new Set(store.get().news.filter((row) => row.news_article_assets.some((link) => link.asset_id === assetId)).map((row) => row.id));
  return getMarketNews().filter((item) => ids.has(item.id));
}

export function getLessons(markets?: readonly MarketKind[]): Lesson[] {
  // A person only sees the lessons written for their own experience level.
  const { levels, lessons } = store.get();
  const order = levels.map((level) => level.id);
  return lessons
    .map((row) => ({ row, rank: lessonRank(order, prefs.levelId, row.level) }))
    .filter((entry): entry is { row: (typeof lessons)[number]; rank: number } => entry.rank !== null)
    .filter(({ row }) => includesContent(markets, contentMarkets(`${row.title} ${row.body} ${row.url ?? ''} ${row.source_name ?? ''}`)))
    .sort((a, b) => a.rank - b.rank || a.row.sort_order - b.row.sort_order)
    .map(({ row }) => ({
      id: row.id,
      title: row.title,
      level: levels.find((level) => level.id === row.level)?.label ?? '',
      minutes: row.reading_minutes ?? 0,
      source: row.source_name ?? 'Doon',
      summary: row.body,
      cover: showPublisherImages() ? row.cover_url : null,
    }));
}

export function getLessonRow(id: string) {
  return store.get().lessons.find((row) => row.id === id);
}

// A person's record starts the day they joined: earlier signals are not theirs, and neither are markets they do not trade.
function theirs(row: SignalRow): boolean {
  if (prefs.joinedAt && new Date(row.published_at).getTime() < new Date(prefs.joinedAt).getTime()) return false;
  const asset = assetById(row.asset_id);
  return !!asset && (prefs.markets.length === 0 || prefs.markets.includes(kindOf[asset.asset_class]));
}

function closedRows(realOnly = false, scoped = true): SignalRow[] {
  // Cancelled signals never traded, so they stay out of results and the record.
  return (realOnly ? store.get().signals.filter((row) => !row.is_sample) : visibleSignals())
    .filter((row) => !OPEN.includes(row.status) && row.status !== 'cancelled' && row.closed_at)
    .filter((row) => !scoped || theirs(row));
}

function whenLabel(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

// scoped = false finds any closed signal, for opening one directly; the record itself is always scoped to the person.
export function getClosedSignals(scoped = true): ClosedSignal[] {
  return closedRows(true, scoped)
    .map((row): ClosedSignal | null => {
      const asset = assetById(row.asset_id);
      if (!asset || !row.closed_at) return null;
      const days = Math.floor((Date.now() - new Date(row.closed_at).getTime()) / 86400000);
      const tp = row.highest_tp ?? (row.status === 'tp3_hit' ? 3 : 0);
      const won = tp >= 1 || row.status === 'tp3_hit' || (row.result_r ?? 0) > 0;
      const expired = !won && row.status === 'expired';
      const outcome: ClosedSignal['outcome'] = won ? 'target' : expired ? 'expired' : 'stop';
      const r = row.result_r ?? 0;
      const f = (value: number | null) => (value === null ? '-' : formatPrice(asset, value, false));
      const outcomeLabel =
        row.status === 'tp3_hit'
          ? 'TP3 hit'
          : won && tp === 2
            ? 'TP2 hit (closed)'
            : won && tp === 1
              ? 'TP1 hit (closed)'
              : expired
                ? 'Expired'
                : 'Stopped out';
      return {
        id: row.id,
        pair: asset.symbol,
        market: kindOf[asset.asset_class],
        icon: iconFor(asset),
        side: row.direction,
        timeframe: timeframeOf(row),
        whenLabel: whenLabel(days),
        ageDays: days,
        outcome,
        resultLabel: `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}R`,
        outcomeLabel,
        levelValues: { entry: f(row.entry_price), sl: f(row.stop_loss), tp1: f(row.tp1), tp2: f(row.tp2), tp3: f(row.tp3) },
        numbers: { entry: row.entry_price, sl: row.stop_loss, tp1: row.tp1, tp2: row.tp2, tp3: row.tp3 },
        reason: row.reason ?? undefined,
        explanation: explanationOf(row),
        highestTp: row.highest_tp ?? 0,
        resultR: r,
        closeText: visibleCloseText(row.close_text, row.close_text_status, row.status, row.highest_tp),
        closedStatus: row.status === 'tp3_hit' || row.status === 'stopped' || row.status === 'expired' ? row.status : undefined,
        closedAt: row.closed_at,
        movePct: row.result_pct == null ? undefined : `${row.result_pct > 0 ? '+' : row.result_pct < 0 ? '−' : ''}${Math.abs(row.result_pct).toFixed(2)}%`,
      };
    })
    .filter((item): item is ClosedSignal => item !== null);
}

// Read directly from the SQL `signal_stats` view; no client-side aggregation.
export function getRecordSummary(period: StatsPeriod, assetClass = 'all'): RecordSummary {
  const row = store.get().stats.find(
    (s) => s.period === period && s.asset_class === assetClass && s.symbol === 'all',
  );
  if (!row || row.closed_count === 0) {
    return { winRate: '-', net: 0, netResult: '0.0R', avgResult: '0.0R', closed: 0, targets: 0, stops: 0, expired: 0 };
  }
  const net = Number(row.net_r ?? 0);
  const avg = Number(row.avg_r ?? 0);
  return {
    winRate: row.win_rate === null ? '-' : `${Math.round(Number(row.win_rate))}%`,
    net,
    netResult: `${net > 0 ? '+' : net < 0 ? '−' : ''}${Math.abs(net).toFixed(1)}R`,
    avgResult: `${avg > 0 ? '+' : avg < 0 ? '−' : ''}${Math.abs(avg).toFixed(2)}R`,
    closed: row.closed_count,
    targets: row.wins,
    stops: row.losses,
    expired: row.expired_count,
  };
}

// "Why this signal": the written explanation only once it has passed every check, otherwise the facts that were measured.
function explanationOf(row: SignalRow): ExplanationData {
  const status = row.explanation_status ?? 'none';
  return { status, text: status === 'ready' ? (row.explanation_text ?? undefined) : undefined, facts: row.facts };
}
