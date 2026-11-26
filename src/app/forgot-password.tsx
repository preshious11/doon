import { spacing } from '@/theme';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { isValidEmail } from '@/utils/email';
import { useAuth } from '@/state/auth-context';
import { haptics } from '@/utils/haptics';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const { requestReset } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    if (busy) return;
    if (!isValidEmail(email)) {
      setError('Enter a valid email address');
      haptics.error();
      return;
    }
    setBusy(true);
    const { error: failure } = await requestReset(email.trim());
    setBusy(false);
    if (failure) {
      setError(failure);
      haptics.error();
      return;
    }
    router.push({ pathname: '/verify', params: { email: email.trim(), flow: 'reset' } });
  };

  return (
    <Screen glow="top" scroll footer={<Button label="Send code" onPress={submit} disabled={busy} />}>
      <View style={styles.block}>
        <AppText variant="title3" accessibilityRole="header">
          Recover account
        </AppText>
        <AppText variant="footnote" color="textSecondary">
          Enter your email address to recover your account
        </AppText>
      </View>
      <View style={styles.field}>
        <TextField
          label="Email address"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (error) setError(undefined);
          }}
          error={error}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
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
