import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type SegmentedControlProps<T extends string> = {
  options: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
};

export function SegmentedControl<T extends string>({ options, selected, onSelect }: SegmentedControlProps<T>) {
  const styles = useStyles();
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {options.map((option) => {
        const isSelected = option.id === selected;
        return (
          <PressableFeedback
            key={option.id}
            haptic="selection"
            
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: isSelected }}
            onPress={() => onSelect(option.id)}
            style={[styles.segment, isSelected && styles.selected]}>
            <AppText variant="subheadMedium" color={isSelected ? 'textPrimary' : 'textSecondary'} numberOfLines={1}>
              {option.label}
            </AppText>
          </PressableFeedback>
        );
      })}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  track: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, padding: spacing.xs },
  segment: { flex: 1, minHeight: touchTarget - spacing.xs * 2, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: colors.glassSelected },
}));
