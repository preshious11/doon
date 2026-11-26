import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { ChartIntervalMenu, tvInterval } from '@/components/chart-interval-menu';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { TradingViewChart } from '@/components/trading-view-chart';
import { useChartInterval } from '@/data/sort-store';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type AssetChartProps = { symbol: string; name: string; label: string };

export function AssetChart({ symbol, name, label }: AssetChartProps) {
  const styles = useStyles();
  const [interval] = useChartInterval();
  const [version, setVersion] = useState(0);
  const first = useRef(true);

  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      setVersion((current) => current + 1);
    }, []),
  );

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <ChartIntervalMenu />
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel="Open chart full screen"
          onPress={() => router.push({ pathname: '/asset-chart', params: { symbol, label } })}
          style={styles.expand}>
          <Icon source={require('@/assets/icons/chart-expand.svg')} size={iconSize.md} color="textPrimary" />
        </PressableFeedback>
      </View>
      <View style={styles.chart} accessible accessibilityLabel={`Price chart for ${name}`}>
        <TradingViewChart key={version} symbol={symbol} interval={tvInterval(interval)} />
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, zIndex: 2 },
  chart: { width: '100%', aspectRatio: 1, borderRadius: radius.sm, overflow: 'hidden' },
  expand: {
    width: touchTarget,
    height: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.segmentTrack,
  },
}));
