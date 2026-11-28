import type { ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { controlHeight, radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';
import { hitSlopFor } from '@/utils/hit-slop';

type PillProps = {
  label: string;
  selected?: boolean;
  onPress: () => void;
  trailing?: ReactNode;
  role?: 'radio' | 'button';
  expanded?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Pill({ label, selected = false, onPress, trailing, role = 'radio', expanded, style }: PillProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <PressableFeedback
      haptic="selection"
      hitSlop={hitSlopFor(controlHeight)}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role === 'radio' ? { selected } : { expanded }}
      onPress={onPress}
      rippleColor={selected ? colors.rippleDark : colors.rippleLight}
      style={[styles.pill, selected ? styles.selected : styles.idle, style]}>
      <AppText variant="footnoteMedium" color={selected ? 'onPillSelected' : 'textPrimary'}>
        {label}
      </AppText>
      {trailing}
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  pill: {
    minHeight: controlHeight,
    paddingHorizontal: spacing.xxl,
    minWidth: controlHeight * 2,
    flexShrink: 0,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.pillSelected },
  idle: { backgroundColor: colors.surface },
}));
