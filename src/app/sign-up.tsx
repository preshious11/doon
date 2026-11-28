import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { LegalLine } from '@/components/legal-line';
import { Logo } from '@/components/logo';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { SocialButtons } from '@/components/social-buttons';
import { TermsModal } from '@/components/terms-modal';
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

  const [agreeOpen, setAgreeOpen] = useState(false);
  const [declined, setDeclined] = useState(false);

  // Step 1: check the form. Nothing is created yet; the agreement opens.
  const submit = () => {
    if (busy) return;
    const badEmail = !isValidEmail(email);
    const shortPassword = password.length < MIN_PASSWORD;
    setError(badEmail ? 'Enter a valid email address' : undefined);
    setPasswordError(shortPassword ? `Use at least ${MIN_PASSWORD} characters` : undefined);
    if (badEmail || shortPassword) {
      haptics.error();
      return;
    }
    setDeclined(false);
    setAgreeOpen(true);
  };

  // Step 2: Accept creates the account with the version that was shown. Decline creates nothing.
  const accept = async (version: string) => {
    if (busy) return;
    setBusy(true);
    const result = await signUp(email.trim(), password, version);
    setBusy(false);
    setAgreeOpen(false);
    // Let the agreement finish closing before the next screen opens; a sheet opened while it closes can come up full height.
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (result.error) {
      setError(result.error);
      haptics.error();
      return;
    }
    saveEmail(email.trim());
    if (result.needsCode) {
      router.push({ pathname: '/verify', params: { email: email.trim(), flow: 'signup' } });
    } else {
      // The "Email confirmed" sheet appears by itself over the first setup step.
      Keyboard.dismiss();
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
        <LegalLine action="signUp" />
        <Button label="Sign up" onPress={submit} disabled={busy} />
        {declined ? (
          <AppText variant="footnote" color="negativeText" accessibilityRole="alert">
            {t('legal.declined.signUp')}
          </AppText>
        ) : null}
        <TermsModal
          visible={agreeOpen}
          busy={busy}
          onAccept={accept}
          onDecline={() => {
            setAgreeOpen(false);
            setDeclined(true);
          }}
        />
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
  footerLink: {
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
