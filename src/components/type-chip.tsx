import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function TypeChip({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.chip}>
      <AppText variant="captionSemibold">{label}</AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  chip: {
    backgroundColor: colors.chipFill,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
}));
