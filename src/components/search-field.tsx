import { Platform, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { minTouchTarget, radius, spacing, typography, iconSize } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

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
    ...typography.footnote,
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: spacing.sm,
  },
}));
