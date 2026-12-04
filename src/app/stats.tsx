import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { SidePill } from '@/components/side-pill';
import { Icon } from '@/components/icon';
import { PairIcon } from '@/components/pair-icon';
import { ResultsDetail } from '@/components/results-detail';
import { Pill } from '@/components/pill';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { SortButton } from '@/components/sort-button';
import { StateMessage } from '@/components/state-message';
import { getClosedSignals, getRecordSummary } from '@/data/catalogue';
import { sortClosedSignals } from '@/data/sort-signals';
import { useStatsAsset, useStatsSort, type StatsAsset, type StatsSort } from '@/data/sort-store';
import type { ClosedSignal, StatsPeriod } from '@/data/types';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { hitSlopFor } from '@/utils/hit-slop';
import { useCopy } from '@/lib/copy';
import { HeadlineCard, LiveRecordCard, StrictCard, windowSample } from '@/components/strict-record';
import { useRemote } from '@/hooks/use-remote';
import { loadLiveRecord, loadStrictRows, pickStrictRow } from '@/lib/results-strict';

const periods: readonly { id: StatsPeriod; label: string }[] = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'All' },
];

type Outcome = 'all' | 'won' | 'lost';

const outcomes: readonly { id: Outcome; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];

const periodDays: Record<StatsPeriod, number> = { '7d': 7, '30d': 30, all: Infinity };

const assetLabels: Record<StatsAsset, string> = {
  all: 'All assets',
  crypto: 'Crypto',
  forex: 'Forex',
  stocks: 'Stocks',
  commodities: 'Commodities',
};

const sortLabels: Record<StatsSort, string> = {
  newest: 'Newest',
  oldest: 'Oldest',
  best: 'Best',
  worst: 'Worst',
};

const assetClassMap: Record<StatsAsset, string> = {
  all: 'all',
  crypto: 'crypto',
  forex: 'forex',
  stocks: 'stock',
  commodities: 'commodity',
};

export default function StatsScreen() {
  const t = useCopy();
  const styles = useStyles();
  const [period, setPeriod] = useState<StatsPeriod>('30d');
  const [outcome, setOutcome] = useState<Outcome>('all');
  const [market] = useStatsAsset();
  const [sort] = useStatsSort();

  const summary = getRecordSummary(period, assetClassMap[market]);
  const strict = useRemote(loadStrictRows, []).result;
  const live = useRemote(loadLiveRecord, []).result;
  const strictRows = strict.state === 'ready' ? strict.data : [];
  const fullRow = pickStrictRow(strictRows, period, 'full', assetClassMap[market]);
  const sinceRow = pickStrictRow(strictRows, period, 'since_gates', assetClassMap[market]);
  const everything = getClosedSignals();
  const results = sortClosedSignals(
    everything.filter(
      (item) =>
        item.ageDays < periodDays[period] &&
        (outcome === 'all' || (outcome === 'won') === (item.outcome === 'target')) &&
        (market === 'all' || item.market === market),
    ),
    sort,
  );
  const decided = summary.targets + summary.stops;
  const winShare = decided === 0 ? 0 : summary.targets / decided;

  const header = (
    <View style={styles.header}>
      <BackButton />
      <View style={styles.titleRow}>
        <AppText variant="title" accessibilityRole="header" style={styles.titleText}>
          Statistics
        </AppText>
        {everything.length === 0 ? null : (
          <SortButton
            label={sortLabels[sort]}
            accessibilityLabel={`Sort results, ${sortLabels[sort]}`}
            onPress={() => router.push('/stats-sort-sheet')}
          />
        )}
      </View>
    </View>
  );

  if (everything.length === 0) {
    return (
      <Screen scroll topOffset={spacing.lg} header={header}>
        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Icon source={require('@/assets/icons/stats-empty.svg')} size={iconSize.lg} color="textSecondary" />
          </View>
          <StateMessage
            kind="empty"
            title={t('stats.empty.title')}
            body={t('stats.empty.body')}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll topOffset={spacing.lg} header={header}>
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <AppText variant="headlineMedium" accessibilityRole="header">
            Signal record
          </AppText>
          <View style={styles.period} accessibilityRole="tablist">
            {periods.map((option) => {
              const selected = option.id === period;
              return (
                <PressableFeedback
                  key={option.id}
                  haptic="selection"
                  hitSlop={hitSlopFor(spacing.xxl, 0)}
                  accessibilityRole="tab"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onPress={() => setPeriod(option.id)}
                  style={[styles.periodItem, selected ? styles.periodSelected : null]}>
                  <AppText variant="footnoteBold">{option.label}</AppText>
                </PressableFeedback>
              );
            })}
          </View>
        </View>

        {strict.state === 'ready' ? (
        <View
          accessible
          accessibilityLabel={`Win rate ${summary.winRate}. Net result ${summary.netResult}. ${summary.closed} closed. ${summary.targets} hit a target, ${summary.stops} stopped out.`}
          style={styles.card}>
          <View style={styles.metrics}>
            <Metric label="Win rate" value={summary.winRate} />
            <Metric label="Net result" value={summary.netResult} color={summary.net > 0 ? 'positive' : summary.net < 0 ? 'negative' : 'textPrimary'} />
            <Metric label="Closed" value={String(summary.closed)} align="flex-end" />
          </View>
          <View style={styles.split}>
            <View style={[styles.splitWon, { flex: winShare }]} />
            <View style={[styles.splitLost, { flex: 1 - winShare }]} />
          </View>
          {summary.closed < 30 ? (
            <AppText variant="caption" color="textTertiary">
              {`Based on only ${summary.closed} closed ${summary.closed === 1 ? 'signal' : 'signals'}. That is too few to say how the signals perform.`}
            </AppText>
          ) : null}
          {strict.state === 'ready' ? (
            <AppText variant="caption" color="textTertiary">
              {windowSample(summary.closed, fullRow?.closed_from ?? null, fullRow?.closed_to ?? null, t)}
            </AppText>
          ) : null}
          <View style={styles.splitLabels}>
            <AppText variant="caption" color="textTertiary">{`${summary.targets} won · ${summary.stops} lost${summary.expired ? ` · ${summary.expired} expired` : ''}`}</AppText>
            <AppText variant="caption" color="textTertiary">{`Avg ${summary.avgResult}`}</AppText>
          </View>
        </View>
        ) : strict.state === 'error' ? (
          <StateMessage kind="error" title={t('results.error')} />
        ) : (
          <StateMessage kind="loading" label={t('results.loading')} />
        )}
        {strict.state === 'ready' ? <StrictCard row={fullRow} /> : null}
        <View style={styles.card}>
          <AppText variant="footnoteBold" color="textSecondary">
            How we count
          </AppText>
          <AppText variant="caption" color="textTertiary">
            R is the result measured in units of risk: 1R is the distance from entry to the stop loss, so +2R means the signal gained twice what it risked and -1R means it lost what it risked. A signal is a win when it reaches TP1 (scored at the highest TP hit before any stop), a loss when stopped before TP1 (-1R), and expired (0R) if it closes after entry without hitting TP1 or stop. Your record counts signals published after you joined, in your markets. A result is only ever changed by a correction, and every correction is shown in the history of that signal.
          </AppText>
        </View>
      </View>

      {strict.state === 'ready' ? (
        <View style={styles.section}>
          <AppText variant="headlineMedium" accessibilityRole="header">
            {t('stats.since.title')}
          </AppText>
          <AppText variant="caption" color="textTertiary">
            {t('stats.since.note')}
          </AppText>
          {live.state === 'ready' ? <LiveRecordCard record={live.data} /> : null}
          <HeadlineCard row={sinceRow} />
          <StrictCard row={sinceRow} />
        </View>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <AppText variant="headlineMedium" accessibilityRole="header">
            Results
          </AppText>
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel={`Asset filter, ${assetLabels[market]}`}
            onPress={() => router.push('/stats-assets-sheet')}
            style={styles.assetButton}>
            <AppText variant="footnoteMedium" numberOfLines={1}>
              {assetLabels[market]}
            </AppText>
            <Icon source={require('@/assets/icons/chevron-down.svg')} size={iconSize.xs} color="textPrimary" />
          </PressableFeedback>
        </View>
        <View style={styles.filters}>
          {outcomes.map((option) => (
            <Pill
              key={option.id}
              label={option.label}
              selected={option.id === outcome}
              onPress={() => setOutcome(option.id)}
              style={styles.grow}
            />
          ))}
        </View>

        {results.length === 0 ? (
          <StateMessage kind="empty" title="No results" body={t('stats.filterEmpty')} />
        ) : (
          <View style={styles.list}>
            {results.map((item) => (
              <ResultCard key={item.id} item={item} />
            ))}
          </View>
        )}
      </View>

      <ResultsDetail />
    </Screen>
  );
}

function Metric({
  label,
  value,
  color = 'textPrimary',
  align = 'flex-start',
}: {
  label: string;
  value: string;
  color?: 'textPrimary' | 'positive' | 'negative';
  align?: 'flex-start' | 'flex-end';
}) {
  const styles = useStyles();
  return (
    <View style={[styles.metric, { alignItems: align }]}>
      <AppText variant="caption" color="textTertiary">
        {label}
      </AppText>
      <AppText variant="title3Bold" color={color} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
    </View>
  );
}

function ResultCard({ item }: { item: ClosedSignal }) {
  const won = item.outcome === 'target';
  const expired = item.outcome === 'expired';
  const resultColor = won ? 'positive' : expired ? 'textSecondary' : 'negativeText';
  const styles = useStyles();
  const sideWord = item.side === 'buy' ? 'Buy' : 'Sell';
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${item.pair}, ${sideWord}, ${item.timeframe}, ${item.whenLabel}. ${item.resultLabel}, ${item.outcomeLabel}`}
      onPress={() => router.push({ pathname: '/signal/[id]', params: { id: item.id } })}
      style={styles.result}>
      <View style={styles.resultLeft}>
        <View style={styles.pair}>
          <PairIcon icon={item.icon} />
          <AppText variant="bodyMedium" numberOfLines={2} style={styles.pairName}>
            {item.pair}
          </AppText>
        </View>
        <View style={styles.sideRow}>
          <SidePill side={item.side} />
          <AppText variant="caption" color="textTertiary">
            {`${item.timeframe} · ${item.whenLabel}`}
          </AppText>
        </View>
      </View>
      <View style={styles.resultRight}>
        <AppText variant="bodyBold" color={resultColor} tabular>
          {item.resultLabel}
        </AppText>
        <AppText variant="caption" color="textTertiary">
          {item.outcomeLabel}
        </AppText>
      </View>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  titleRow: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  titleText: { flexShrink: 1 },
  empty: { marginTop: spacing.xxl, alignItems: 'center', gap: spacing.md },
  emptyIcon: {
    width: spacing.xxxl * 2,
    height: spacing.xxxl * 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { marginTop: spacing.xxxl, gap: spacing.md },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  period: {
    flexDirection: 'row',
    backgroundColor: colors.segmentTrack,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  periodItem: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  periodSelected: { backgroundColor: colors.segmentSelected },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.lg },
  metrics: { flexDirection: 'row', justifyContent: 'space-between' },
  metric: { gap: spacing.xs },
  split: { flexDirection: 'row', gap: spacing.xs, height: spacing.xs, borderRadius: radius.pill, overflow: 'hidden' },
  splitWon: { backgroundColor: colors.positive },
  splitLost: { backgroundColor: colors.negative },
  splitLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  grow: { flexGrow: 1 },
  assetButton: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  list: { gap: spacing.md },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  resultLeft: { gap: spacing.xs, flexShrink: 1 },
  pair: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pairName: { flexShrink: 1 },
  sideRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  resultRight: { alignItems: 'flex-end', gap: spacing.xs },
}));
