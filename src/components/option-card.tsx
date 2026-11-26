import { View } from 'react-native';
import type { ImageSource } from 'expo-image';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type OptionCardProps = {
  label: string;
  icon: ImageSource | number;
  selected: boolean;
  onPress: () => void;
  mode: 'radio' | 'checkbox';
};

export function OptionCard({ label, icon, selected, onPress, mode }: OptionCardProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <PressableFeedback
      haptic="selection"
      accessibilityRole={mode === 'radio' ? 'radio' : 'checkbox'}
      accessibilityLabel={label}
      accessibilityState={mode === 'radio' ? { selected } : { checked: selected }}
      onPress={onPress}
      rippleColor={selected ? colors.rippleDark : colors.rippleLight}
      style={[styles.card, selected ? styles.selected : styles.idle]}>
      <View style={styles.iconSlot}>
        <Icon source={icon} size={iconSize.lg} color={selected ? 'onBrandPrimary' : 'textSecondary'} />
      </View>
      <AppText
        variant="bodyMedium"
        color={selected ? 'onBrandPrimary' : 'textSecondary'}
        style={styles.label}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  card: {
    flex: 1,
    minHeight: spacing.xxxl * 4,
    gap: spacing.md,
    borderRadius: radius.md,
    padding: spacing.lg,
    justifyContent: 'space-between',
    borderWidth: 2,
  },
  idle: { backgroundColor: colors.surfaceOption, borderColor: colors.surfaceOption },
  selected: { backgroundColor: colors.brandPrimary, borderColor: colors.brandText },
  iconSlot: { height: iconSize.lg, width: iconSize.lg },
  label: { flexShrink: 1 },
}));
