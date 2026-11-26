import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, spacing, touchTarget } from '@/theme';

type SortButtonProps = {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
};

export function SortButton({ label, accessibilityLabel, onPress }: SortButtonProps) {
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={styles.button}>
      <Icon source={require('@/assets/icons/sort.svg')} size={iconSize.md} color="textPrimary" />
      <AppText variant="subheadMedium">{label}</AppText>
      <Icon source={require('@/assets/icons/chevron-down.svg')} size={iconSize.xs} color="textPrimary" />
    </PressableFeedback>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
