import { Platform, TextInput, View, type TextInputProps } from 'react-native';

import { AppText } from '@/components/app-text';
import { minTouchTarget, radius, spacing, typography } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

type TextFieldProps = TextInputProps & {
  label: string;
  error?: string;
};

export function TextField({ label, error, style, ...rest }: TextFieldProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.wrap}>
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.textSecondary}
        selectionColor={colors.brandText}
        style={[styles.input, error ? styles.inputError : null, style]}
        {...rest}
      />
      {error ? (
        <AppText variant="footnote" color="negative" style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { alignSelf: 'stretch' },
  input: {
    ...typography.footnote,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceInput,
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
  },
  inputError: { borderColor: colors.negative },
  error: { marginTop: spacing.xs, marginLeft: spacing.lg },
}));
