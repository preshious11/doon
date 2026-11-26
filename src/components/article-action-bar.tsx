import type { ImageSource } from 'expo-image';
import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type ArticleActionBarProps = {
  label: string;
  icon: ImageSource | number;
  onPress: () => void;
};

export function ArticleActionBar({ label, icon, onPress }: ArticleActionBarProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      rippleColor={colors.rippleDark}
      style={styles.button}>
      <AppText variant="footnoteBold" color="onBrandPrimary" style={styles.label}>
        {label}
      </AppText>
      <Icon source={icon} size={iconSize.xs} />
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  button: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
  },
  label: { flexShrink: 1, textAlign: 'center' },
}));
