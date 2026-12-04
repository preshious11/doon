import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useCopy } from '@/lib/copy';
import { formatDay, formatPercent, formatProfitFactor, formatR } from '@/lib/results-format';
import type { LiveRecord, StrictRow } from '@/lib/results-strict';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

/** "12 signals, 1 Nov 2026 to 7 Nov 2026": every percentage and every result travels with this line. */
export function windowSample(count: number, from: string | null, to: string | null, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (count === 0 || !from || !to) return t('stats.window.none');
  return t(count === 1 ? 'stats.sample.one' : 'stats.sample', { n: count, from: formatDay(from), to: formatDay(to) });
}

function Metric({ label, value, tone = 'textPrimary' }: { label: string; value: string; tone?: 'textPrimary' | 'positive' | 'negative' }) {
  const styles = useStyles();
  return (
    <View style={styles.metric}>
      <AppText variant="caption" color="textTertiary">
        {label}
      </AppText>
      <AppText variant="title3Bold" color={tone} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
    </View>
  );
}

const toneOf = (value: number | null | undefined): 'textPrimary' | 'positive' | 'negative' => (value === null || value === undefined || value === 0 ? 'textPrimary' : value > 0 ? 'positive' : 'negative');

/** The figures held to the final exit: net result, average per trade, profit factor, with the sample size and date range. */
export function StrictCard({ row }: { row: StrictRow | undefined }) {
  const t = useCopy();
  const styles = useStyles();
  const n = row?.strict_n ?? 0;
  const sample = windowSample(n, row?.date_from ?? null, row?.date_to ?? null, t);
  return (
    <View accessible accessibilityLabel={`${t('stats.strict.title')}. ${t('stats.strict.net')} ${formatR(row?.net_r_final_exit)}. ${t('stats.strict.avg')} ${formatR(row?.avg_r_final_exit)}. ${sample}`} style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary">
        {t('stats.strict.title')}
      </AppText>
      <View style={styles.metrics}>
        <Metric label={t('stats.strict.net')} value={formatR(row?.net_r_final_exit)} tone={toneOf(row?.net_r_final_exit)} />
        <Metric label={t('stats.strict.avg')} value={formatR(row?.avg_r_final_exit)} tone={toneOf(row?.avg_r_final_exit)} />
        <Metric label={t('stats.strict.pf')} value={row ? formatProfitFactor({ profit_factor: row.profit_factor, no_losses: row.no_losses }, t) : '-'} />
      </View>
      <AppText variant="caption" color="textTertiary">
        {sample}
      </AppText>
      <AppText variant="caption" color="textTertiary">
        {t('stats.strict.note')}
      </AppText>
    </View>
  );
}

/** The headline for a window: win rate and net result counted at the best target reached, with the sample size and date range. */
export function HeadlineCard({ row }: { row: StrictRow | undefined }) {
  const t = useCopy();
  const styles = useStyles();
  const n = row?.closed_count ?? 0;
  const sample = windowSample(n, row?.closed_from ?? null, row?.closed_to ?? null, t);
  return (
    <View accessible accessibilityLabel={`${t('stats.headline.title')}. Win rate ${formatPercent(row?.win_rate)}. ${t('stats.strict.net')} ${formatR(row?.net_r)}. ${sample}`} style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary">
        {t('stats.headline.title')}
      </AppText>
      <View style={styles.metrics}>
        <Metric label="Win rate" value={formatPercent(row?.win_rate)} />
        <Metric label={t('stats.strict.net')} value={formatR(row?.net_r)} tone={toneOf(row?.net_r)} />
        <Metric label={t('stats.strict.avg')} value={formatR(row?.avg_r)} tone={toneOf(row?.avg_r)} />
      </View>
      <AppText variant="caption" color="textTertiary">
        {sample}
      </AppText>
      <AppText variant="caption" color="textTertiary">
        {t('stats.headline.note')}
      </AppText>
    </View>
  );
}

/** How far the live record has got towards its target (100 closed signals), with the figures held to the final exit and the date range. */
export function LiveRecordCard({ record }: { record: LiveRecord | null }) {
  const t = useCopy();
  const styles = useStyles();
  const n = record?.closed_count ?? 0;
  const target = record?.target ?? 100;
  const share = Math.min(100, Math.round((n / Math.max(1, target)) * 100));
  const line = !record || n === 0 ? t('stats.live.none') : t('stats.live.line', { n, target, net: formatR(record.net_r_final_exit), pf: formatProfitFactor({ profit_factor: record.profit_factor, no_losses: record.no_losses }, t) });
  const range = windowSample(n, record?.date_from ?? null, record?.date_to ?? null, t);
  return (
    <View accessible accessibilityLabel={`${t('stats.live.title')}. ${line} ${range}`} style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary">
        {t('stats.live.title')}
      </AppText>
      <AppText variant="subhead" color="textPrimary">
        {line}
      </AppText>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${share}%` }]} />
      </View>
      <AppText variant="caption" color="textTertiary">
        {range}
      </AppText>
      <AppText variant="caption" color="textTertiary">
        {t('stats.live.note')}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  metric: { flexGrow: 1, flexBasis: 0, minWidth: spacing.huge * 2, gap: spacing.xs },
  progressTrack: { height: spacing.xs, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  progressFill: { height: spacing.xs, borderRadius: radius.pill, backgroundColor: colors.positive },
}));
