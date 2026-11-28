import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DirectionArrow } from '@/components/direction-badge';
import { PressableFeedback } from '@/components/pressable-feedback';
import { resultColor } from '@/components/result-color';
import type { MarketQuote } from '@/data/types';
import { useLayout } from '@/hooks/use-layout';
import { maxDenseFontScale, radius, spacing, iconSize } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function useMarketTileWidth() {
  const { columnWidth, padding } = useLayout();
  return Math.round((columnWidth - padding * 2 - spacing.sm * 2) / 2.6);
}

export function MarketTile({ quote }: { quote: MarketQuote }) {
  const styles = useStyles();
  const width = useMarketTileWidth();
  const color = quote.direction === 'up' ? 'positive' : 'negative';
  const hasCryptoPrice = Boolean(quote.price);

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={
        hasCryptoPrice
          ? `${quote.symbol}, ${quote.market}, ${quote.price}, ${quote.direction === 'up' ? 'up' : 'down'} ${quote.changeLabel?.replace(/^[+-]/, '') ?? ''}`
          : `${quote.name ?? quote.symbol}, ${quote.market}${quote.signalStatus ? `, ${quote.signalStatus}` : ''}`
      }
      onPress={() => router.push({ pathname: '/asset/[symbol]', params: { symbol: quote.symbol } })}
      style={[styles.tile, { width }]}>
      <AppText variant="footnoteMedium" color="textTertiary" numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
        {quote.symbol}
      </AppText>
      {hasCryptoPrice ? (
        <>
          <AppText variant="bodyBold" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={maxDenseFontScale}>
            {quote.price}
          </AppText>
          <View style={styles.change}>
            {quote.direction ? <DirectionArrow direction={quote.direction} size={iconSize.xs} /> : null}
            <AppText variant="captionMedium" color={color} tabular numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
              {quote.changeLabel}
            </AppText>
          </View>
        </>
      ) : quote.signalStatus ? (
        <>
          <AppText variant="footnoteBold" color={quote.sinceEntryLabel ? resultColor(quote.resultTone) : 'textTertiary'} numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
            {quote.sinceEntryLabel ?? quote.signalStatus}
          </AppText>
          <AppText variant="caption" color="textTertiary" numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
            {quote.asOf ? `${quote.signalStatus} · as of ${quote.asOf}` : quote.signalStatus}
          </AppText>
        </>
      ) : (
        <>
          <AppText variant="footnoteMedium" numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
            {quote.name ?? quote.symbol}
          </AppText>
          <AppText variant="caption" color="textTertiary" numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
            {quote.market}
          </AppText>
        </>
      )}
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  tile: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  change: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
}));
