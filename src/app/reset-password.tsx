import { spacing } from '@/theme';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { useAuth } from '@/state/auth-context';
import { haptics } from '@/utils/haptics';

const MIN_LENGTH = 8;

export default function ResetPasswordScreen() {
  const [password, setPassword] = useState('');
  const { updatePassword, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    if (busy) return;
    if (password.length < MIN_LENGTH) {
      setError(`Use at least ${MIN_LENGTH} characters`);
      haptics.error();
      return;
    }
    setBusy(true);
    const { error: failure } = await updatePassword(password);
    setBusy(false);
    if (failure) {
      setError(failure);
      haptics.error();
      return;
    }
    haptics.success();
    try { await signOut(); } catch {
      setError('Password updated. Sign-out failed. Try signing out again.');
      return;
    }
    router.replace('/sign-in');
  };

  return (
    <Screen glow="top" scroll footer={<Button label="Reset password" onPress={submit} disabled={busy} />}>
      <View style={styles.block}>
        <AppText variant="title3" accessibilityRole="header">
          Reset password
        </AppText>
        <AppText variant="footnote" color="textSecondary">
          Enter a new password
        </AppText>
      </View>
      <View style={styles.field}>
        <TextField
          label="New password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            if (error) setError(undefined);
          }}
          error={error}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  field: { marginTop: spacing.xxl },
});
