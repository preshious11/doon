import { View } from 'react-native';

import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type StepIndicatorProps = {
  current: number;
  total?: number;
};

export function StepIndicator({ current, total = 4 }: StepIndicatorProps) {
  const styles = useStyles();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${total}`}
      accessibilityValue={{ min: 1, max: total, now: current + 1 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.segment, i === current ? styles.active : styles.idle]} />
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  segment: { height: spacing.sm, borderRadius: radius.pill },
  active: { width: spacing.xxl, backgroundColor: colors.brandText },
  idle: { width: spacing.md, backgroundColor: colors.indicatorIdle },
}));
