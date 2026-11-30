import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SectionHeader } from '@/components/section-header';
import { StateMessage } from '@/components/state-message';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { historyLines, type HistoryRow } from '@/lib/signal-history';
import { supabase } from '@/lib/supabase';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

async function loadHistory(signalId: string): Promise<HistoryRow[]> {
  const { data, error } = await supabase.from('signal_history').select('id, signal_id, kind, occurred_at, change').eq('signal_id', signalId);
  if (error) throw new Error(error.message);
  return (data ?? []) as HistoryRow[];
}

/** Every event of one signal, oldest first, including any level that was ever corrected. */
export function SignalHistory({ signalId }: { signalId: string }) {
  const t = useCopy();
  const styles = useStyles();
  const { result, reload } = useRemote(() => loadHistory(signalId), [signalId]);

  return (
    <View style={styles.section}>
      <SectionHeader title={t('history.title')} />
      {result.state === 'loading' ? <StateMessage kind="loading" label={t('history.loading')} /> : null}
      {result.state === 'error' ? (
        <StateMessage kind="error" title={t('history.error')} actionLabel={t('history.retry')} onAction={reload} actionStyle="link" />
      ) : null}
      {result.state === 'ready' ? <HistoryList rows={result.data} /> : null}
    </View>
  );
}

function HistoryList({ rows }: { rows: HistoryRow[] }) {
  const t = useCopy();
  const styles = useStyles();
  const lines = historyLines(rows, t);
  if (lines.length === 0) return <StateMessage kind="empty" title={t('history.empty')} />;
  return (
    <View style={styles.card}>
      {lines.map((line) => (
        <View key={line.id} style={styles.line} accessible accessibilityLabel={`${line.label}, ${line.when}${line.detail ? `. ${line.detail}` : ''}`}>
          <View style={styles.row}>
            <AppText variant="footnote" color="textPrimary" style={styles.label}>
              {line.label}
            </AppText>
            <AppText variant="footnote" color="textTertiary">
              {line.when}
            </AppText>
          </View>
          {line.detail ? (
            <AppText variant="footnote" color="textSecondary">
              {line.detail}
            </AppText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  section: { gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  line: { gap: spacing.xs },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  label: { flexShrink: 1 },
}));
