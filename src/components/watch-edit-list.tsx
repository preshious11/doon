import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PairIcon } from '@/components/pair-icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { MarketKind, WatchlistItem } from '@/data/types';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

const marketLabel: Record<MarketKind, string> = {
  crypto: 'Crypto',
  forex: 'Forex',
  stocks: 'Stocks',
  commodities: 'Commodities',
  indices: 'Indices',
};

type WatchEditListProps = {
  items: WatchlistItem[];
  onRemove: (symbol: string) => void;
  onMoveUp: (symbol: string) => void;
};

export function WatchEditList({ items, onRemove, onMoveUp }: WatchEditListProps) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {items.map((item, index) => {
        const side = item.side === 'buy' ? 'Buy' : item.side === 'sell' ? 'Sell' : null;
        return (
          <Fragment key={item.symbol}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <View style={styles.row}>
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.symbol} from watchlist`}
                onPress={() => onRemove(item.symbol)}
                style={styles.action}>
                <Icon source={require('@/assets/icons/watch-edit-remove.svg')} size={iconSize.lg} />
              </PressableFeedback>
              <View style={styles.text}>
                <View style={styles.nameRow}>
                  {item.icon ? <PairIcon icon={item.icon} /> : null}
                  <AppText variant="bodyMedium" numberOfLines={1} style={styles.name}>
                    {item.symbol}
                  </AppText>
                </View>
                <AppText variant="caption" color="textTertiary">
                  {side ? `${marketLabel[item.market]} · ${side}` : marketLabel[item.market]}
                </AppText>
              </View>
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel={
                  index === 0 ? `Move ${item.symbol} to the bottom` : `Move ${item.symbol} up`
                }
                onPress={() => onMoveUp(item.symbol)}
                style={styles.action}>
                <Icon source={require('@/assets/icons/watch-edit-reorder.svg')} size={iconSize.lg} color="textSecondary" />
              </PressableFeedback>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  action: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: spacing.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flexShrink: 1 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: spacing.md },
}));
