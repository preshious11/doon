import type { LevelNumbers, NewsItem, PairIconSpec } from './types';

export type SignalDetailTone = 'neutral' | 'positive' | 'negative' | 'muted';

export type SignalDetailStatus = 'active' | 'closed';

export type SignalDetailLevel = {
  label: string;
  value: string;
  tone: SignalDetailTone;
  hit?: boolean;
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
  /** True while price has not reached the entry: the progress bar is hidden and the label says so. */
  waiting?: boolean;
  entryExpired?: boolean;
  /** "Valid to enter until 14:05", for a signal that has not been entered. */
  validUntilLabel?: string;
  progressLabel: string;
  progressTone: 'positive' | 'negative' | 'neutral';
  summaryLabel: string;
  summaryValue: string;
  explanation: ExplanationView;
  proxyNote?: string;
  stopMoveNote?: string;
  // False once a target has been hit: the entry is no longer open, so there is nothing to trade on.
  entryOpen: boolean;
  // For a closed signal: how it ended, in words, and the steps it went through.
  closeSummary?: string;
  timeline?: { label: string; when: string }[];
  news: NewsItem[];
  primaryPlatform: SignalPlatform;
  otherPlatforms: SignalPlatform[];
};

// What "Why this signal" shows: the written text when it has passed every check, otherwise lines of measured facts (with a caption while
// the text is still being prepared).
export type ExplanationView = { text?: string; lines: string[]; caption?: string };
