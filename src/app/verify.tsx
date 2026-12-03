import { spacing } from '@/theme';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { OtpInput } from '@/components/otp-input';
import { Screen } from '@/components/screen';
import { TextLink } from '@/components/text-link';
import { maskEmail } from '@/utils/email';
import { useAuth } from '@/state/auth-context';
import { haptics } from '@/utils/haptics';

const CODE_LENGTH = 6;

export default function VerifyScreen() {
  const params = useLocalSearchParams<{ email?: string; flow?: string }>();
  const email = typeof params.email === 'string' ? params.email : '';
  const flow: 'signup' | 'reset' = params.flow === 'reset' ? 'reset' : 'signup';
  const [code, setCode] = useState('');
  const { verifyCode, resendCode } = useAuth();
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    const { error: failure } = await verifyCode(email, code, flow);
    setBusy(false);
    if (failure) {
      setError(failure);
      haptics.error();
      return;
    }
    haptics.success();
    if (flow === 'reset') {
      router.replace('/reset-password');
    } else {
      // The "Email confirmed" sheet appears by itself over the first setup step.
      Keyboard.dismiss();
    }
  };

  const resend = async () => {
    const { error: failure } = await resendCode(email, flow);
    setError(failure ?? undefined);
    setResent(!failure);
  };

  return (
    <Screen
      glow="top"
      scroll
      footer={
        <Button
          label={flow === 'reset' ? 'Confirm code' : 'Verify account'}
          onPress={submit}
          disabled={code.length < CODE_LENGTH || busy}
        />
      }>
      <View style={styles.block}>
        <AppText variant="title3" accessibilityRole="header">
          Check your inbox
        </AppText>
        <AppText variant="footnote" color="textSecondary">
          {`We’ve sent a six digit code to ${maskEmail(email)}`}
        </AppText>
      </View>
      <View style={styles.code}>
        <OtpInput value={code} onChange={setCode} length={CODE_LENGTH} />
      </View>
      {error ? (
        <AppText variant="footnote" color="negativeText" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <TextLink
        label={resent ? 'Code sent again' : 'Resend code'}
        onPress={resend}
        accessibilityLabel="Resend code"
      />
      <TextLink label="Wrong email?" onPress={() => router.back()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  code: { marginTop: spacing.xxl, marginBottom: spacing.xs },
});
