import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DirectionArrow } from '@/components/direction-badge';
import { sideLabel, type Side } from '@/lib/side';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

// Neutral Buy or Sell label with a small arrow. It never uses the profit or loss colours.
export function SidePill({ side }: { side: Side }) {
  const styles = useStyles();
  const { word, direction } = sideLabel(side);
  return (
    <View style={styles.pill}>
      <DirectionArrow direction={direction} size={iconSize.xs} neutral />
      <AppText variant="footnote" color="textPrimary">
        {word}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    backgroundColor: colors.chipFill,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs / 2,
  },
}));
