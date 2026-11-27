import { Platform, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, radius, spacing, typography, iconSize } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';
import { hitSlopFor } from '@/utils/hit-slop';

type SearchFieldProps = {
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
};

export function SearchField({ placeholder, value, onChangeText }: SearchFieldProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Icon source={require('@/assets/icons/search-field.svg')} size={iconSize.md} color="textTertiary" />
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        selectionColor={colors.brandText}
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={styles.input}
      />
      {value.length > 0 ? (
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChangeText('')}
          hitSlop={hitSlopFor(iconSize.md)}
          style={styles.clearBtn}>
          <View style={styles.clearDisc}>
            <Icon source={require('@/assets/icons/cancel-x.svg')} size={iconSize.xs} color="onDestructive" />
          </View>
        </PressableFeedback>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    alignSelf: 'stretch',
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surfaceOption,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
  },
  input: {
    ...typography.body,
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: Platform.select({ ios: spacing.sm, android: spacing.xs }),
    paddingHorizontal: 0,
  },
  clearBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
  },
  clearDisc: {
    width: iconSize.md,
    height: iconSize.md,
    borderRadius: radius.pill,
    backgroundColor: colors.negative,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
