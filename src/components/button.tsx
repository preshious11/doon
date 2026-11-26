import { Platform } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

export function Button({ label, onPress, disabled = false }: ButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      rippleColor={colors.rippleDark}
      style={[styles.base, disabled ? styles.disabled : styles.enabled]}>
      <AppText
        variant="footnoteBold"
        color={disabled ? 'onButtonDisabled' : 'onBrandPrimary'}
        maxFontSizeMultiplier={1.4}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  base: {
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    alignSelf: 'stretch',
  },
  enabled: { backgroundColor: colors.brandPrimary },
  disabled: { backgroundColor: colors.buttonDisabled },
}));
