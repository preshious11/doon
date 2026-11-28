import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PairIcon } from '@/components/pair-icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { resultColor } from '@/components/result-color';
import type { MarketKind, WatchlistItem } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

const marketLabel: Record<MarketKind, string> = {
  crypto: 'Crypto',
  forex: 'Forex',
  stocks: 'Stocks',
  commodities: 'Commodities',
  indices: 'Indices',
};

export function WatchlistCard({ items }: { items: WatchlistItem[] }) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {items.map((item, index) => {
        const side = item.side === 'buy' ? 'Buy' : item.side === 'sell' ? 'Sell' : null;
        return (
          <View key={item.symbol}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <PressableFeedback
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/asset/[symbol]', params: { symbol: item.symbol } })}
              accessibilityLabel={`${item.symbol}, ${marketLabel[item.market]}, ${side ? `latest signal ${side}` : 'no active signal'}${item.price ? `. ${item.price}, ${item.changeLabel}` : ''}`}
              style={styles.row}>
              <View style={styles.left}>
                <View style={styles.nameRow}>
                  {item.icon ? <PairIcon icon={item.icon} /> : null}
                  <AppText variant="bodyMedium">{item.symbol}</AppText>
                </View>
                <AppText variant="caption" color="textTertiary">
                  {side ? `${marketLabel[item.market]} · ${side}` : (item.name ? `${item.name} · ${marketLabel[item.market]}` : marketLabel[item.market])}
                </AppText>
              </View>
              {item.price ? (
                <View style={styles.right}>
                  <AppText variant="bodyBold" tabular>
                    {item.price}
                  </AppText>
                  <AppText variant="footnoteMedium" color={item.direction === 'up' ? 'positive' : 'negative'} tabular>
                    {item.changeLabel}
                  </AppText>
                </View>
              ) : item.signalStatus ? (
                <View style={styles.right}>
                  <AppText variant="footnoteBold" color={item.sinceEntryLabel ? resultColor(item.resultTone) : 'textTertiary'} tabular>
                    {item.sinceEntryLabel ?? item.signalStatus}
                  </AppText>
                  <AppText variant="caption" color="textTertiary">
                    {item.asOf ? `${item.signalStatus} · as of ${item.asOf}` : item.signalStatus}
                  </AppText>
                </View>
              ) : null}
            </PressableFeedback>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.md, gap: spacing.md },
  left: { gap: spacing.sm, flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  right: { alignItems: 'flex-end', gap: spacing.xs },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
}));
