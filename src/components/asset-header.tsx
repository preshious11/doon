import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { resultColor } from '@/components/result-color';
import { PairIcon } from '@/components/pair-icon';
import type { AssetDetail } from '@/data/asset';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function AssetHeader({ asset }: { asset: AssetDetail }) {
  const styles = useStyles();
  const up = asset.direction !== 'down';
  const changeColor = up ? 'positive' : 'negative';

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${asset.name}, ${asset.symbol}, ${asset.marketLabel}${asset.price ? `. ${asset.price}, ${asset.changeLabel}` : ''}`}
      style={styles.wrap}>
      <View style={styles.identity}>
        {asset.icon ? <PairIcon icon={asset.icon} size={iconSize.lg} /> : null}
        <View style={styles.names}>
          <AppText variant="title3Bold" numberOfLines={1}>
            {asset.name}
          </AppText>
          <AppText variant="footnote" color="textSecondary" numberOfLines={1}>
            {asset.symbol} · {asset.marketLabel}
          </AppText>
        </View>
      </View>
      {asset.price ? (
        <View style={styles.priceRow}>
          <AppText variant="largeTitle" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.price}>
            {asset.price}
          </AppText>
          {asset.changeLabel ? (
            <View style={[styles.change, { backgroundColor: up ? styles.up.backgroundColor : styles.down.backgroundColor }]}>
              <AppText variant="footnoteBold" color={changeColor} tabular>
                {up ? '▲' : '▼'} {asset.changeLabel}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : asset.signalStatus ? (
        <View style={styles.priceRow}>
          <AppText variant="title3Bold" color={asset.sinceEntryLabel ? resultColor(asset.resultTone) : 'textTertiary'} tabular>
            {asset.sinceEntryLabel ?? asset.signalStatus}
          </AppText>
          <AppText variant="footnote" color="textSecondary">
            {asset.signalStatus}
          </AppText>
        </View>
      ) : null}
      {asset.proxyNote || asset.priceNote ? (
        <AppText variant="caption" color="textTertiary">
          {[asset.proxyNote, asset.priceNote].filter(Boolean).join(' · ')}
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { gap: spacing.md },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  names: { flexShrink: 1, gap: spacing.xs },
  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md },
  price: { flexShrink: 1 },
  change: { borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  up: { backgroundColor: colors.positiveTint },
  down: { backgroundColor: colors.negativeTint },
}));
