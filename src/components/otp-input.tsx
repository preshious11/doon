import { useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  length?: number;
};

export function OtpInput({ value, onChange, length = 6 }: OtpInputProps) {
  const styles = useStyles();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      accessibilityRole="none"
      style={styles.row}>
      {Array.from({ length }, (_, i) => {
        const digit = value[i];
        return (
          <View key={i} style={[styles.box, digit ? styles.filled : null]}>
            <AppText variant="otp">{digit ?? ''}</AppText>
          </View>
        );
      })}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={length}
        caretHidden
        autoFocus
        accessibilityLabel={`${length} digit verification code`}
        style={styles.hidden}
      />
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  row: { flexDirection: 'row', gap: spacing.xs, alignSelf: 'stretch' },
  box: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: { borderColor: colors.brandText },
  hidden: { ...StyleSheet.absoluteFill, opacity: 0, color: 'transparent' },
}));
