import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { EquityCurve } from '@/components/equity-curve';
import { PressableFeedback } from '@/components/pressable-feedback';
import { SectionHeader } from '@/components/section-header';
import { StateMessage } from '@/components/state-message';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { formatPercent, formatProfitFactor, formatR, sampleLine, type ResultsRow } from '@/lib/results-format';
import { supabase } from '@/lib/supabase';
import { radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type Curve = { n: number; cumulative_r_final_exit: number | null }[];

async function loadResults(): Promise<{ rows: ResultsRow[]; curve: Curve }> {
  const [summary, curve] = await Promise.all([
    supabase.from('results_summary').select('*'),
    supabase.from('results_equity_curve').select('n, cumulative_r_final_exit').order('n'),
  ]);
  if (summary.error) throw new Error(summary.error.message);
  if (curve.error) throw new Error(curve.error.message);
  return { rows: (summary.data ?? []) as ResultsRow[], curve: (curve.data ?? []) as Curve };
}

/** The extra results: first target next to the final-exit result, profit factor, largest drop, the running total, and the split by rule and timeframe. */
export function ResultsDetail() {
  const t = useCopy();
  const styles = useStyles();
  const { result, reload } = useRemote(loadResults, []);

  if (result.state === 'loading') return <StateMessage kind="loading" label={t('results.loading')} />;
  if (result.state === 'error') {
    return <StateMessage kind="error" title={t('results.error')} actionLabel={t('results.retry')} onAction={reload} actionStyle="link" />;
  }
  const all = result.data.rows.find((row) => row.dimension === 'all');
  if (!all) return null;
  const rules = result.data.rows.filter((row) => row.dimension === 'rule');
  const timeframes = result.data.rows.filter((row) => row.dimension === 'timeframe');

  return (
    <View style={styles.section}>
      <SectionHeader title={t('results.title')} />

      <View style={styles.card}>
        <View style={styles.pair}>
          <Metric label={t('results.firstTarget')} value={formatPercent(all.first_target_rate)} />
          <Metric label={t('results.finalExit')} value={formatR(all.avg_r_final_exit)} />
        </View>
        <AppText variant="caption" color="textTertiary">
          {t('results.firstTargetNote')}
        </AppText>
        <View style={styles.pair}>
          <Metric label={t('results.finished')} value={String(all.wins_final_exit)} />
          <Metric label={t('results.lost')} value={String(all.losses_final_exit)} />
        </View>
        <AppText variant="caption" color="textTertiary">
          {sampleLine(all, t)}
        </AppText>
        {all.short_record ? (
          <AppText variant="caption" color="textSecondary">
            {t('results.short')}
          </AppText>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.pair}>
          <Metric label={t('results.profitFactor')} value={formatProfitFactor(all, t)} />
          <Metric label={t('results.drawdown')} value={all.max_drawdown_r === null ? '-' : formatR(-all.max_drawdown_r)} />
          <Metric label={t('results.net')} value={formatR(all.net_r_final_exit)} />
        </View>
        <AppText variant="caption" color="textTertiary">
          {sampleLine(all, t)}
        </AppText>
      </View>

      <EquityCurve totals={result.data.curve.map((p) => Number(p.cumulative_r_final_exit ?? 0))} sample={sampleLine(all, t)} />

      <Breakdown title={t('results.byRule')} rows={rules} label={(row) => t(`rule.${row.key}`)} />
      <Breakdown title={t('results.byTimeframe')} rows={timeframes} label={(row) => row.key} />

      <View style={styles.card}>
        <AppText variant="footnoteBold" color="textSecondary">
          {t('results.counts.title')}
        </AppText>
        <View style={styles.pair}>
          <Metric label={t('results.cancelled')} value={String(all.cancelled_count)} />
          <Metric label={t('results.expired')} value={String(all.expired_count)} />
          <Metric label={t('results.neverEntered')} value={String(all.never_entered_count)} />
        </View>
      </View>

      <PressableFeedback
        accessibilityRole="link"
        accessibilityLabel={t('results.howLink')}
        onPress={() => router.push('/how-results-are-counted' as never) /* typed routes regenerate when Metro next starts */}
        style={styles.link}>
        <AppText variant="bodyMedium" color="link">
          {t('results.howLink')}
        </AppText>
      </PressableFeedback>
      <AppText variant="caption" color="textTertiary">
        {t('results.past')}
      </AppText>
    </View>
  );
}

function Breakdown({ title, rows, label }: { title: string; rows: ResultsRow[]; label: (row: ResultsRow) => string }) {
  const t = useCopy();
  const styles = useStyles();
  if (rows.length === 0) return null;
  return (
    <View style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary">
        {title}
      </AppText>
      {rows.map((row) => (
        <View key={row.key} style={styles.breakdown} accessible>
          <AppText variant="bodyMedium">{label(row)}</AppText>
          <View style={styles.pair}>
            <Metric label={t('results.firstTarget')} value={formatPercent(row.first_target_rate)} />
            <Metric label={t('results.finalExit')} value={formatR(row.avg_r_final_exit)} />
          </View>
          <AppText variant="caption" color="textTertiary">
            {sampleLine(row, t)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.metric}>
      <AppText variant="caption" color="textTertiary">
        {label}
      </AppText>
      <AppText variant="title3Bold" tabular>
        {value}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  section: { marginTop: spacing.xxxl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.lg },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  metric: { flexGrow: 1, flexBasis: 0, minWidth: spacing.huge * 2, gap: spacing.xs },
  breakdown: { gap: spacing.sm },
  link: { minHeight: touchTarget, justifyContent: 'center' },
}));
