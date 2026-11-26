import { router } from 'expo-router';

import { Icon } from '@/components/icon';
import { Pill } from '@/components/pill';
import { useChartInterval, type ChartInterval } from '@/data/sort-store';
import { iconSize } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export const chartIntervals: readonly { id: ChartInterval; label: string; tv: string }[] = [
  { id: '1m', label: '1 minute', tv: '1' },
  { id: '3m', label: '3 minutes', tv: '3' },
  { id: '5m', label: '5 minutes', tv: '5' },
  { id: '15m', label: '15 minutes', tv: '15' },
  { id: '30m', label: '30 minutes', tv: '30' },
  { id: '45m', label: '45 minutes', tv: '45' },
  { id: '1H', label: '1 hour', tv: '60' },
  { id: '2H', label: '2 hours', tv: '120' },
  { id: '3H', label: '3 hours', tv: '180' },
  { id: '4H', label: '4 hours', tv: '240' },
  { id: '1D', label: '1 day', tv: 'D' },
  { id: '1W', label: '1 week', tv: 'W' },
  { id: '1M', label: '1 month', tv: 'M' },
];

export function tvInterval(id: ChartInterval) {
  return chartIntervals.find((option) => option.id === id)?.tv ?? '60';
}

export function ChartIntervalMenu() {
  const styles = useStyles();
  const [interval] = useChartInterval();

  return (
    <Pill
      role="button"
      label={interval}
      onPress={() => router.push('/chart-interval-sheet')}
      style={styles.pill}
      trailing={<Icon source={require('@/assets/icons/chevron-down.svg')} size={iconSize.xs} color="textPrimary" />}
    />
  );
}

const useStyles = createStyles((colors) => ({
  pill: { alignSelf: 'flex-start', backgroundColor: colors.segmentTrack },
}));
