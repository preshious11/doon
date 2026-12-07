import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import type { JournalRow, JournalSummary } from '@/lib/journal';
import { formatPercent, formatR, formatDay, timeframeLabel } from '@/lib/results-format';
import { supabase } from '@/lib/supabase';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

async function loadJournal(): Promise<{ rows: JournalRow[]; summary: JournalSummary | null }> {
  const [rows, summary] = await Promise.all([
    supabase.from('journal_view').select('*').order('created_at', { ascending: false }),
    supabase.from('journal_summary').select('*').maybeSingle(),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  if (summary.error) throw new Error(summary.error.message);
  return { rows: (rows.data ?? []) as JournalRow[], summary: (summary.data ?? null) as JournalSummary | null };
}

// Profile > Journal: the trades the person said they took, with a short summary of how those signals ended.
export default function JournalScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { result, reload } = useRemote(loadJournal, []);
  useFocusEffect(useCallback(() => reload(), [reload]));

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            {t('journal.title')}
          </AppText>
        </View>
      }>
      {result.state === 'loading' ? <StateMessage kind="loading" label={t('journal.loading')} /> : null}
      {result.state === 'error' ? <StateMessage kind="error" title={t('journal.error')} actionLabel={t('results.retry')} onAction={reload} actionStyle="link" /> : null}
      {result.state === 'ready' && result.data.rows.length === 0 ? <StateMessage kind="empty" title={t('journal.empty.title')} body={t('journal.empty.body')} /> : null}
      {result.state === 'ready' && result.data.rows.length > 0 ? (
        <View style={styles.stack}>
          {result.data.summary ? <Summary summary={result.data.summary} /> : null}
          {result.data.rows.map((row) => (
            <PressableFeedback
              key={row.id}
              accessibilityRole="button"
              accessibilityLabel={`${row.symbol}, ${row.direction === 'buy' ? t('journal.buy') : t('journal.sell')}, ${row.is_closed ? formatR(row.outcome_r) : t('journal.open')}`}
              onPress={() => router.push({ pathname: '/journal/[id]', params: { id: row.id } })}
              style={styles.row}>
              <View style={styles.rowText}>
                <AppText variant="bodyMedium" numberOfLines={2}>
                  {row.symbol}
                </AppText>
                <AppText variant="caption" color="textTertiary">
                  {`${row.direction === 'buy' ? t('journal.buy') : t('journal.sell')} · ${timeframeLabel(row.timeframe)} · ${formatDay(row.created_at)}`}
                </AppText>
              </View>
              <View style={styles.rowEnd}>
                <AppText variant="bodyBold" tabular>
                  {row.is_closed ? formatR(row.outcome_r) : t('journal.open')}
                </AppText>
                {row.user_result_r !== null ? (
                  <AppText variant="caption" color="textTertiary" tabular>
                    {t('journal.mine', { r: formatR(row.user_result_r) })}
                  </AppText>
                ) : null}
              </View>
            </PressableFeedback>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

function Summary({ summary }: { summary: JournalSummary }) {
  const t = useCopy();
  const styles = useStyles();
  const range = summary.closed > 0 && summary.date_from && summary.date_to ? t(summary.closed === 1 ? 'results.sample.one' : 'results.sample', { n: summary.closed, from: formatDay(summary.date_from), to: formatDay(summary.date_to) }) : t('journal.summary.none');
  return (
    <View style={styles.card}>
      <View style={styles.metrics}>
        <Metric label={t('journal.trades')} value={String(summary.trades)} />
        <Metric label={t('journal.totalR')} value={formatR(summary.total_r)} />
        <Metric label={t('results.firstTarget')} value={formatPercent(summary.first_target_rate)} />
        {summary.final_exit_n > 0 ? <Metric label={t('journal.finalExit')} value={formatR(summary.final_exit_total_r)} /> : null}
      </View>
      <AppText variant="caption" color="textTertiary">
        {range}
      </AppText>
      {summary.closed > 0 && summary.short_record ? (
        <AppText variant="caption" color="textSecondary">
          {t('results.short')}
        </AppText>
      ) : null}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.metric}>
      <AppText variant="title3Bold" tabular>
        {value}
      </AppText>
      <AppText variant="caption" color="textTertiary">
        {label}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.lg },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  metric: { flexGrow: 1, flexBasis: 0, minWidth: spacing.huge * 2, gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg },
  rowText: { flexShrink: 1, gap: spacing.xs },
  rowEnd: { alignItems: 'flex-end', gap: spacing.xs },
}));
