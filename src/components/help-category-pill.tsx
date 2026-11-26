import { Platform } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type HelpCategoryPillProps = { label: string; selected: boolean; onPress: () => void };

export function HelpCategoryPill({ label, selected, onPress }: HelpCategoryPillProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <PressableFeedback
      haptic="selection"
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      rippleColor={selected ? colors.rippleDark : colors.rippleLight}
      style={[styles.pill, selected ? styles.selected : styles.idle]}>
      <AppText variant="subheadMedium" color={selected ? 'onPillSelected' : 'textPrimary'}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  pill: {
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  idle: { backgroundColor: colors.surface },
  selected: { backgroundColor: colors.pillSelected },
}));
