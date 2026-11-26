import * as ScreenOrientation from 'expo-screen-orientation';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { ChartIntervalMenu, tvInterval } from '@/components/chart-interval-menu';
import { TradingViewChart } from '@/components/trading-view-chart';
import { useChartInterval } from '@/data/sort-store';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export default function AssetChartScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [interval] = useChartInterval();
  const { symbol, label } = useLocalSearchParams<{ symbol: string; label?: string }>();

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
    };
  }, []);

  if (!symbol) return null;

  return (
    <View
      style={[
        styles.root,
        { paddingLeft: insets.left, paddingRight: insets.right, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}>
      <StatusBar hidden />
      <View style={styles.chart} accessible accessibilityLabel={`Full screen price chart for ${label ?? symbol}`}>
        <TradingViewChart symbol={symbol} interval={tvInterval(interval)} fullscreen />
      </View>
      <View style={[styles.menu, { top: insets.top + spacing.sm, right: insets.right + spacing.sm * 2 + touchTarget }]}>
        <ChartIntervalMenu />
      </View>
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel="Close full screen chart"
        onPress={() => router.back()}
        style={[styles.close, { top: insets.top + spacing.sm, right: insets.right + spacing.sm }]}>
        <Icon source={require('@/assets/icons/cancel-x.svg')} size={iconSize.md} color="textPrimary" />
      </PressableFeedback>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  chart: { flex: 1 },
  menu: { position: 'absolute', zIndex: 3 },
  close: {
    position: 'absolute',
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.glassWash,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
