import type { ResultTone } from './trade-result';

export type Direction = 'up' | 'down';

export type MarketKind = 'crypto' | 'forex' | 'commodities' | 'stocks' | 'indices';

export type MarketQuote = {
  symbol: string;
  name?: string;
  market: MarketKind;
  price?: string;
  changeLabel?: string;
  direction?: Direction;
  signalStatus?: string;
  sinceEntryLabel?: string;
  /** Colour of sinceEntryLabel: the result of the trade, never the price direction. */
  resultTone?: ResultTone;
  asOf?: string;
};

export type CoinLeg = { char: string; color: string; fontSize?: number; logo?: number; plate?: 'light' | 'dark' };

export type PairIconSpec = { kind: 'image' } | { kind: 'coins'; legs: CoinLeg[] };

export type LevelNumbers = { entry: number; sl: number; tp1: number; tp2: number | null; tp3: number | null };

export type SignalLevel = {
  label: string;
  value: string;
  upcoming?: boolean;
  /** The target has been hit. */
  hit?: boolean;
};

export type Signal = {
  id: string;
  pair: string;
  market: MarketKind;
  icon: PairIconSpec;
  side: 'buy' | 'sell';
  postedAgo: string;
  isCrypto?: boolean;
  price?: string;
  priceAsOf?: string;
  marketDataPending?: boolean;
  statusLabel?: string;
  /** True while price has not reached the entry: no profit, loss or progress is shown until it does. */
  waiting?: boolean;
  /** True when a signal that was never entered has passed the time in which it can still be entered. */
  entryExpired?: boolean;
  /** The moment the entry window ends, ISO. */
  validUntil?: string;
  /** Result of the trade since entry, for example "+1.24% since entry". Built from tradeResult(). */
  sinceEntryLabel?: string;
  resultTone?: ResultTone;
  resultPct?: number;
  proxyNote?: string;
  levels: SignalLevel[];
  progressPct: number;
  progressTone: ResultTone;
  progressTarget: string;
  timeframe?: string;
  numbers?: LevelNumbers;
  reason?: string;
  /** What "Why this signal" shows: the written explanation once it has passed every check, otherwise the measured facts. */
  explanation?: ExplanationData;
  isSample?: boolean;
  // For markets without a streamed price: when the last candle behind the progress figure was stored.
  asOf?: string;
};

export type MarketAlert = {
  id: string;
  postedAgo: string;
  headline: string;
  body: string;
  articleId?: string;
  signalId?: string;
  assetSymbol?: string;
};

export type WatchlistItem = {
  symbol: string;
  name?: string;
  market: MarketKind;
  icon?: PairIconSpec;
  side?: 'buy' | 'sell';
  price?: string;
  changeLabel?: string;
  direction?: Direction;
  signalStatus?: string;
  sinceEntryLabel?: string;
  resultTone?: ResultTone;
  asOf?: string;
};

export type RecentSearch = {
  id: string;
  label: string;
  marketLabel: string;
};

export type MarketSummary = {
  market: MarketKind;
  label: string;
  activeSignals: number;
};

export type NewsItem = {
  id: string;
  category: string;
  source: string;
  postedAgo: string;
  headline: string;
  image?: string | null;
  /** The summary the feed supplied (up to 600 characters). Cards cut it at a sentence near 500. */
  summary?: string;
  /** The publisher's own page. */
  url?: string;
};

export type Lesson = {
  id: string;
  title: string;
  level: string;
  minutes: number;
  source: string;
  summary: string;
  cover?: string | null;
};

export type ClosedSignal = {
  id: string;
  pair: string;
  market: MarketKind;
  icon: PairIconSpec;
  side: 'buy' | 'sell';
  timeframe: string;
  whenLabel: string;
  ageDays: number;
  outcome: 'target' | 'stop' | 'expired';
  resultLabel: string;
  outcomeLabel: string;
  /** The written account of how it closed, from the backend. When absent the app uses its plain sentence. */
  closeText?: string;
  /** How the signal closed, so a stop or expiry after a target is not described as a plain stop or a target. */
  closedStatus?: 'tp3_hit' | 'stopped' | 'expired';
  levelValues: { entry: string; sl: string; tp1: string; tp2: string; tp3: string };
  numbers?: LevelNumbers;
  reason?: string;
  explanation?: ExplanationData;
  /** The highest target reached (0 to 3) and the result in R, for the plain result line. */
  highestTp?: number;
  resultR?: number;
  closedAt: string;
  // How far price moved from entry to the exit, as a percentage, when it was recorded.
  movePct?: string;
};

export type StatsPeriod = '7d' | '30d' | 'all';

export type RecordSummary = {
  winRate: string;
  // Net result in R, as a number, so the screen can colour it by sign.
  net: number;
  netResult: string;
  avgResult: string;
  closed: number;
  targets: number;
  stops: number;
  expired: number;
};

export type ExplanationData = { status: 'none' | 'pending' | 'ready' | 'gave_up'; text?: string; facts?: unknown };
