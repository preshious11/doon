import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DirectionArrow } from '@/components/direction-badge';
import { PairIcon } from '@/components/pair-icon';
import { toneColor } from '@/components/signal-detail-tone';
import type { SignalDetail } from '@/data/signal-detail-types';
import { iconSize, spacing } from '@/theme';

export function SignalDetailHeader({ detail }: { detail: SignalDetail }) {
  const sideWord = detail.side === 'buy' ? 'Buy' : 'Sell';
  const sideColor = detail.side === 'buy' ? 'positive' : 'negative';

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${detail.pair}. ${sideWord}, ${detail.timeframe}. ${detail.metaLabel}. ${detail.headline}, ${detail.subline}`}
      style={styles.row}>
      <View style={styles.pair}>
        <View style={styles.pairRow}>
          <PairIcon icon={detail.icon} size={iconSize.lg} />
          <AppText variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.name}>
            {detail.pair}
          </AppText>
        </View>
        <View style={styles.sideRow}>
          <DirectionArrow direction={detail.side === 'buy' ? 'up' : 'down'} size={iconSize.xs} />
          <AppText variant="footnote" color={sideColor}>
            {sideWord} · {detail.timeframe}
          </AppText>
          <AppText variant="footnote" color="textSecondary" numberOfLines={1} style={styles.meta}>
            · {detail.metaLabel}
          </AppText>
        </View>
      </View>
      <View style={styles.price}>
        <AppText variant="title3Bold" color={toneColor[detail.headlineTone]} tabular numberOfLines={1} adjustsFontSizeToFit>
          {detail.headline}
        </AppText>
        <AppText variant="footnoteMedium" color={toneColor[detail.sublineTone]} tabular>
          {detail.subline}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  pair: { flexShrink: 1, gap: spacing.sm },
  pairRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  name: { flexShrink: 1 },
  sideRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  meta: { flexShrink: 1 },
  price: { alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 },
});
