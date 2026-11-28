import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { SocialButtons } from '@/components/social-buttons';
import { TextField } from '@/components/text-field';
import { minTouchTarget, spacing, logoSize } from '@/theme';
import { isValidEmail } from '@/utils/email';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { haptics } from '@/utils/haptics';
import { useCopy } from '@/lib/copy';

const MIN_PASSWORD = 8;

export default function SignUpScreen() {
  const t = useCopy();
  const { setEmail: saveEmail } = useSetup();
  const [email, setEmail] = useState('');
  const { signUp } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();

  const submit = async () => {
    if (busy) return;
    const badEmail = !isValidEmail(email);
    const shortPassword = password.length < MIN_PASSWORD;
    setError(badEmail ? 'Enter a valid email address' : undefined);
    setPasswordError(shortPassword ? `Use at least ${MIN_PASSWORD} characters` : undefined);
    if (badEmail || shortPassword) {
      haptics.error();
      return;
    }
    setBusy(true);
    const result = await signUp(email.trim(), password);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      haptics.error();
      return;
    }
    saveEmail(email.trim());
    if (result.needsCode) {
      router.push({ pathname: '/verify', params: { email: email.trim(), flow: 'signup' } });
    } else {
      Keyboard.dismiss();
      router.push('/account-verified');
    }
  };

  return (
    <Screen
      glow="top"
      scroll
      footer={
        <PressableFeedback
          accessibilityRole="link"
          accessibilityLabel="Already have an account? Sign in"
          onPress={() => router.replace('/sign-in')}
          style={styles.footerLink}>
          <AppText variant="footnoteMedium" color="textSecondary">
            Already have an account?{' '}
            <AppText variant="footnoteMedium" color="brandText">
              Sign in
            </AppText>
          </AppText>
        </PressableFeedback>
      }>
      <View style={styles.header}>
        <Logo size={logoSize.md} />
        <View style={styles.titleBlock}>
          <AppText variant="largeTitle" accessibilityRole="header" style={styles.heading}>
            One App. All <AppText variant="largeTitle" color="brandText">Assets</AppText>
          </AppText>
          <AppText variant="footnote" color="textSecondary">
            {t('signUp.subtitle')}
          </AppText>
        </View>
      </View>

      <View style={styles.form}>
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
          returnKeyType="next"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            if (passwordError) setPasswordError(undefined);
          }}
          error={passwordError}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button label="Sign up" onPress={submit} disabled={busy} />
        <AppText variant="caption" color="textTertiary" style={styles.terms}>
          By signing up you accept the{' '}
          <AppText variant="caption" color="link" onPress={() => router.push('/terms')}>
            Terms of use
          </AppText>
          . Not financial advice.
        </AppText>
      </View>

      <View style={styles.social}>
        <SocialButtons />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.lg },
  titleBlock: { gap: spacing.sm },
  heading: { maxWidth: '80%' },
  form: { marginTop: spacing.xxl, gap: spacing.lg },
  social: { marginTop: spacing.xxl, alignItems: 'center' },
  terms: { textAlign: 'center' },
  footerLink: {
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
