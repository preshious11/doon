import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { quietLines, type QuietSummary as Summary } from '@/lib/quiet-summary';
import { supabase } from '@/lib/supabase';
import { spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

async function loadSummary(): Promise<Summary> {
  const { data, error } = await supabase.rpc('quiet_market_summary');
  if (error) throw new Error(error.message);
  return data as Summary;
}

/** Under an empty state: what the rules checked in the last 24 hours and why nothing was published. It stays away if it cannot be loaded. */
export function QuietSummary() {
  const t = useCopy();
  const styles = useStyles();
  const { result } = useRemote(loadSummary, []);
  if (result.state !== 'ready') return null;
  const lines = quietLines(result.data, t);
  if (lines.length === 0) return null;
  return (
    <View style={styles.stack} accessible accessibilityLabel={lines.join(' ')}>
      {lines.map((line) => (
        <AppText key={line} variant="footnote" color="textTertiary" style={styles.line}>
          {line}
        </AppText>
      ))}
    </View>
  );
}

const useStyles = createStyles(() => ({
  stack: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.lg },
  line: { textAlign: 'center' },
}));
