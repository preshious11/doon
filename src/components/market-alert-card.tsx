import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { MarketAlert } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function MarketAlertCard({ alert }: { alert: MarketAlert }) {
  const styles = useStyles();
  const onPress = alert.signalId
    ? () => router.push({ pathname: '/signal/[id]', params: { id: alert.signalId as string } })
    : alert.articleId
      ? () => router.push({ pathname: '/news/[id]', params: { id: alert.articleId as string } })
      : alert.assetSymbol
        ? () => router.push({ pathname: '/asset/[symbol]', params: { symbol: alert.assetSymbol as string } })
        : undefined;

  const content = (
    <>
      <View style={styles.top}>
        <AppText variant="captionMedium" color="warning" style={styles.upper}>
          Market alert
        </AppText>
        <AppText variant="captionMedium" color="textTertiary" style={styles.upper}>
          {alert.postedAgo}
        </AppText>
      </View>
      <AppText variant="headline" style={styles.headline}>
        {alert.headline}
      </AppText>
      <AppText variant="footnote" color="textSecondary">
        {alert.body}
      </AppText>
      <AppText variant="caption" color="textTertiary">
        Not financial advice. Trading carries risk.
      </AppText>
    </>
  );

  if (onPress) {
    return (
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel={`Market alert, ${alert.postedAgo}. ${alert.headline}. ${alert.body}`}
        onPress={onPress}
        style={styles.card}>
        {content}
      </PressableFeedback>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={`Market alert, ${alert.postedAgo}. ${alert.headline}. ${alert.body}`}
      style={styles.card}>
      {content}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  upper: { textTransform: 'uppercase', letterSpacing: 0.5 },
  headline: { marginTop: spacing.xs },
}));
