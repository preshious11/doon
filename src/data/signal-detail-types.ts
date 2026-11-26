import type { LevelNumbers, NewsItem, PairIconSpec } from './types';

export type SignalDetailTone = 'neutral' | 'positive' | 'negative' | 'muted';

export type SignalDetailStatus = 'active' | 'closed';

export type SignalDetailLevel = {
  label: string;
  value: string;
  tone: SignalDetailTone;
};

export type SignalPlatform = {
  id: string;
  name: string;
  logo: number;
  plate?: 'light' | 'dark';
  url: string;
  appUrl?: string;
};

export type SignalDetail = {
  id: string;
  status: SignalDetailStatus;
  pair: string;
  icon: PairIconSpec;
  side: 'buy' | 'sell';
  timeframe: string;
  timeframes: readonly string[];
  metaLabel: string;
  headline: string;
  headlineTone: SignalDetailTone;
  subline: string;
  sublineTone: SignalDetailTone;
  chart?: { symbol: string; numbers: LevelNumbers; formatLabels: Record<string, string> };
  levels: SignalDetailLevel[];
  progressPct: number;
  progressLabel: string;
  progressTone: 'positive' | 'negative';
  summaryLabel: string;
  summaryValue: string;
  rationaleChip: string;
  rationale: string;
  proxyNote?: string;
  stopMoveNote?: string;
  news: NewsItem[];
  primaryPlatform: SignalPlatform;
  otherPlatforms: SignalPlatform[];
};
