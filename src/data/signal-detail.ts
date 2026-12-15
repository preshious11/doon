import { plainResultLine } from '@/lib/close-line';
import { copy } from '@/lib/copy';
import { explanationView } from '@/lib/fact-lines';
import { ago, classOf, getClosedSignals, getMarketNews, getSignals } from './catalogue';
import { logoPlates } from './logo-plates';
import { logos } from './logos';
import { prefs } from './prefs';
import { store, type PlatformRow } from './store';
import type {
  ExplanationView,
  SignalDetail,
  SignalDetailLevel,
  SignalDetailTone,
  SignalPlatform,
} from './signal-detail-types';
import type { ClosedSignal, ExplanationData, MarketKind, NewsItem, Signal } from './types';

const TIMEFRAMES = ['15m', '1H', '4H', '1D'] as const;

export function platformsFor(market: MarketKind): { primary: SignalPlatform; others: SignalPlatform[] } {
  const wanted = classOf[market];
  const offering = store.get().platforms.filter((platform) => platform.markets.includes(wanted));
  const chosen = offering.filter((platform) => prefs.platformSlugs.includes(platform.slug));
  const ordered = [...chosen, ...offering.filter((platform) => !chosen.includes(platform))].map(toPlatform);
  const [primary, ...others] = ordered;
  return { primary, others: others.slice(0, 5) };
}

function toPlatform(row: PlatformRow): SignalPlatform {
  return {
    id: row.slug,
    name: row.name,
    logo: logos[row.logo_url ?? ''] ?? 0,
    plate: logoPlates[row.logo_url ?? ''],
    url: row.url ?? 'https://www.tradingview.com',
    appUrl: row.app_url ?? undefined,
  };
}


type LevelValues = { entry: string; sl: string; tp1: string; tp2: string; tp3: string };


function labelsOf(values: LevelValues, last?: string): Record<string, string> {
  return { tp3: values.tp3, tp2: values.tp2, tp1: values.tp1, entry: values.entry, sl: values.sl, ...(last ? { last } : {}) };
}

function levelRows(values: LevelValues, tones: Record<keyof LevelValues, SignalDetailTone>): SignalDetailLevel[] {
  return [
    { label: 'Entry', value: values.entry, tone: tones.entry },
    { label: 'Stop loss', value: values.sl, tone: tones.sl },
    { label: 'TP1', value: values.tp1, tone: tones.tp1 },
    { label: 'TP2', value: values.tp2, tone: tones.tp2 },
    { label: 'TP3', value: values.tp3, tone: tones.tp3 },
  ];
}

const activeTones: Record<keyof LevelValues, SignalDetailTone> = {
  entry: 'neutral',
  sl: 'negative',
  tp1: 'neutral',
  tp2: 'muted',
  tp3: 'muted',
};

function toNumber(value: string): number {
  return Number(value.replace(/[^0-9.]/g, ''));
}

function riskReward(values: LevelValues): string {
  const risk = Math.abs(toNumber(values.entry) - toNumber(values.sl));
  const reward = Math.abs(toNumber(values.tp2) - toNumber(values.entry));
  if (risk === 0) return '1 : 1.0 at TP2';
  return `1 : ${(reward / risk).toFixed(1)} at TP2`;
}

function valuesFromSignal(signal: Signal): LevelValues {
  const pick = (label: string) => signal.levels.find((l) => l.label === label)?.value ?? '';
  return { entry: pick('Entry'), sl: pick('SL'), tp1: pick('TP 1'), tp2: pick('TP 2'), tp3: pick('TP 3') };
}

function newsFor(market: MarketKind): NewsItem[] {
  const category = market.charAt(0).toUpperCase() + market.slice(1);
  return getMarketNews()
    .filter((n) => n.category === category)
    .slice(0, 2);
}

function activeDetail(signal: Signal): SignalDetail {
  const values = valuesFromSignal(signal);
  const { primary, others } = platformsFor(signal.market);
  const hasRealTp1 = store.get().signalEvents.some(
    (ev) => ev.signal_id === signal.id && ev.kind === 'tp1_hit' && !signal.isSample,
  );
  const headline = signal.price ?? '\u2014';
  const resultLine = signal.entryExpired ? copy('signal.noLongerValid') : signal.waiting ? 'Waiting for entry' : (signal.sinceEntryLabel ?? '');
  const subline = signal.marketDataPending ? 'Awaiting verified market data' :
    [resultLine, signal.asOf ? 'Result as of ' + signal.asOf : null].filter(Boolean).join(' · ');
  const sublineTone: SignalDetailTone = signal.resultTone === 'positive' ? 'positive' : signal.resultTone === 'negative' ? 'negative' : 'muted';
  return {
    id: signal.id,
    status: 'active',
    pair: signal.pair,
    icon: signal.icon,
    side: signal.side,
    timeframe: signal.timeframe ?? '1H',
    timeframes: TIMEFRAMES,
    metaLabel: ['Posted ' + signal.postedAgo, signal.priceAsOf ? 'Price as of ' + signal.priceAsOf : null].filter(Boolean).join(' · '),
    headline,
    headlineTone: 'neutral',
    subline,
    sublineTone,
    chart: signal.numbers ? { symbol: signal.pair, numbers: signal.numbers, formatLabels: labelsOf(values, signal.price) } : undefined,
    levels: levelRows(values, activeTones).map((row) => {
      const source = signal.levels.find((level) => level.label.replace(' ', '') === row.label.replace(' ', ''));
      return source?.hit ? { ...row, hit: true, tone: 'positive' as const } : row;
    }),
    progressPct: signal.progressPct,
    waiting: signal.waiting,
    entryExpired: signal.entryExpired,
    validUntilLabel: signal.waiting && signal.validUntil && !signal.entryExpired ? copy('signal.validUntil', { time: new Date(signal.validUntil).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : undefined,
    progressLabel: signal.entryExpired ? copy('signal.noLongerValid') : signal.waiting ? 'Waiting for entry' : `${signal.progressPct}% to ${signal.progressTarget === 'the stop' ? 'the stop' : signal.progressTarget.replace(' ', '')}`,
    progressTone: signal.progressTone,
    summaryLabel: 'Risk to reward',
    summaryValue: riskReward(values),
    explanation: explanationFor(signal.explanation),
    proxyNote: signal.proxyNote,
    stopMoveNote: hasRealTp1 ? 'Consider moving your stop to entry' : undefined,
    entryOpen: !signal.entryExpired && (!signal.statusLabel || !/TP\s?\d/i.test(signal.statusLabel)),
    news: newsFor(signal.market),
    primaryPlatform: primary,
    otherPlatforms: others,
  };
}

const EVENT_LABELS: Record<string, string> = {
  published: 'Signal published',
  entry_reached: 'Entry reached',
  tp1_hit: 'TP1 hit',
  tp2_hit: 'TP2 hit',
  tp3_hit: 'TP3 hit',
  stopped: 'Stop loss hit',
  expired: 'Signal expired',
  cancelled: 'Cancelled before entry',
  manual_closed: 'Closed by Doon',
};

function timelineFor(signalId: string): { label: string; when: string }[] {
  return store
    .get()
    .signalEvents.filter((event) => event.signal_id === signalId && EVENT_LABELS[event.kind])
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime())
    .map((event) => ({ label: EVENT_LABELS[event.kind], when: ago(event.occurred_at) }));
}

// One plain sentence on how the signal ended. R is the result measured in units of the risk taken (entry to stop).
function closeSummaryFor(item: ClosedSignal): string {
  // A written text only when it has passed every check; otherwise a plain line built from the real numbers.
  if (item.closeText) return item.closeText;
  const status = item.closedStatus === 'stopped' ? 'stopped' : item.closedStatus === 'expired' ? 'expired' : item.closedStatus === 'tp3_hit' ? 'target' : item.outcome === 'target' ? 'target' : item.outcome === 'expired' ? 'expired' : 'stopped';
  return plainResultLine(status, item.highestTp, item.resultR ?? 0, copy);
}

function explanationFor(data: ExplanationData | undefined): ExplanationView {
  return explanationView(data, copy);
}

function closedDetail(item: ClosedSignal): SignalDetail {
  const won = item.outcome === 'target';
  const expired = item.outcome === 'expired';
  const values = item.levelValues;
  const { primary, others } = platformsFor(item.market);
  const closedTones: Record<keyof LevelValues, SignalDetailTone> = won
    ? { entry: 'neutral', sl: 'negative', tp1: 'positive', tp2: 'positive', tp3: 'positive' }
    : { entry: 'neutral', sl: 'negative', tp1: 'muted', tp2: 'muted', tp3: 'muted' };
  return {
    id: item.id,
    status: 'closed',
    pair: item.pair,
    icon: item.icon,
    side: item.side,
    timeframe: item.timeframe,
    timeframes: TIMEFRAMES,
    metaLabel: `Closed ${item.whenLabel.toLowerCase()}`,
    headline: item.resultLabel,
    headlineTone: won ? 'positive' : expired ? 'neutral' : 'negative',
    subline: item.outcomeLabel,
    sublineTone: 'muted',
    chart: item.numbers ? { symbol: item.pair, numbers: item.numbers, formatLabels: labelsOf(values) } : undefined,
    levels: levelRows(values, closedTones),
    progressPct: 100,
    progressLabel: item.outcomeLabel,
    progressTone: won ? 'positive' : 'negative',
    summaryLabel: 'Final result',
    summaryValue: `${item.resultLabel}${item.movePct ? ` · ${item.movePct} price move` : ''} (${item.outcomeLabel})`,
    explanation: explanationFor(item.explanation),
    entryOpen: false,
    closeSummary: closeSummaryFor(item),
    timeline: timelineFor(item.id),
    news: newsFor(item.market),
    primaryPlatform: primary,
    otherPlatforms: others,
  };
}

export function getSignalDetail(id: string): SignalDetail | null {
  const active = getSignals().find((s) => s.id === id);
  if (active) return activeDetail(active);
  const closed = getClosedSignals(false).find((c) => c.id === id);
  return closed ? closedDetail(closed) : null;
}
