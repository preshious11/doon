import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { SidePill } from '@/components/side-pill';
import type { RelatedSignal } from '@/data/article-types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function ArticleRelatedSignal({ signal }: { signal: RelatedSignal }) {
  const styles = useStyles();
  const sideLabel = signal.side === 'buy' ? 'Buy' : 'Sell';
  return (
    <View style={styles.wrap}>
      <AppText variant="headlineMedium" accessibilityRole="header">
        Related signal
      </AppText>
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel={`${signal.pair}, ${sideLabel}, ${signal.timeframe}, ${signal.price}, ${signal.changeLabel}`}
        onPress={() => router.push({ pathname: '/signal/[id]', params: { id: signal.id } })}
        style={styles.row}>
        <View style={styles.left}>
          <AppText variant="bodyMedium">{signal.pair}</AppText>
          <View style={styles.sideRow}>
            <SidePill side={signal.side} />
            <AppText variant="footnote" color="textSecondary">
              {signal.timeframe}
            </AppText>
          </View>
        </View>
        <View style={styles.right}>
          <AppText variant="bodyBold" tabular>
            {signal.price}
          </AppText>
          <AppText variant="footnoteMedium" color={signal.changeTone === 'positive' ? 'positive' : signal.changeTone === 'negative' ? 'negative' : 'textTertiary'} tabular>
            {signal.changeLabel}
          </AppText>
        </View>
      </PressableFeedback>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  left: { gap: spacing.xs, flexShrink: 1 },
  sideRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  right: { gap: spacing.xs, alignItems: 'flex-end' },
}));
