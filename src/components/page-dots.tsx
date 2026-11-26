import { Animated, View } from 'react-native';

import { radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type PageDotsProps = {
  count: number;
  scrollX: Animated.Value;
  pageWidth: number;
  current: number;
};

export function PageDots({ count, scrollX, pageWidth, current }: PageDotsProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.row} accessible accessibilityLabel={`Page ${current + 1} of ${count}`}>
      {Array.from({ length: count }, (_, i) => {
        const range = [(i - 1) * pageWidth, i * pageWidth, (i + 1) * pageWidth];
        return (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              {
                width: scrollX.interpolate({
                  inputRange: range,
                  outputRange: [spacing.md, spacing.xxl, spacing.md],
                  extrapolate: 'clamp',
                }),
                backgroundColor: scrollX.interpolate({
                  inputRange: range,
                  outputRange: [colors.indicatorIdle, colors.brandText, colors.indicatorIdle],
                  extrapolate: 'clamp',
                }),
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const useStyles = createStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { height: spacing.xs, borderRadius: radius.pill },
}));
