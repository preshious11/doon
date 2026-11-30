import { Platform } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

/** A quieter button next to the main action: filled with the sheet surface, white text. */
export function SecondaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.base}>
      <AppText variant="footnoteBold" maxFontSizeMultiplier={1.4} numberOfLines={2} style={styles.label}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  base: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.sheetSurface,
  },
  label: { textAlign: 'center' },
}));
