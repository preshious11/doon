import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { LegalLine } from '@/components/legal-line';
import { Logo } from '@/components/logo';
import { Screen } from '@/components/screen';
import { SocialButtons } from '@/components/social-buttons';
import { TextField } from '@/components/text-field';
import { TextLink } from '@/components/text-link';
import { spacing, logoSize } from '@/theme';
import { isValidEmail } from '@/utils/email';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { haptics } from '@/utils/haptics';
import { useCopy } from '@/lib/copy';

export default function SignInScreen() {
  const t = useCopy();
  const { setEmail: saveEmail } = useSetup();
  const { signIn } = useAuth();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();

  const submit = async () => {
    if (busy) return;
    const badEmail = !isValidEmail(email);
    const noPassword = password.length === 0;
    setEmailError(badEmail ? 'Enter a valid email address' : undefined);
    setPasswordError(noPassword ? 'Enter your password' : undefined);
    if (badEmail || noPassword) {
      haptics.error();
      return;
    }
    setBusy(true);
    const { error } = await signIn(email.trim(), password);
    setBusy(false);
    if (error) {
      setPasswordError(error);
      haptics.error();
      return;
    }
    haptics.success();
    saveEmail(email.trim());
    if (router.canGoBack()) router.dismissAll();
    router.replace('/');
  };

  return (
    <Screen
      glow="top"
      scroll
      footer={
        <View>
          <TextLink label="Forgot password?" onPress={() => router.push('/forgot-password')} />
          <TextLink label="Create account" onPress={() => router.replace('/sign-up')} />
        </View>
      }>
      <View style={styles.header}>
        <Logo size={logoSize.md} />
        <View style={styles.titleBlock}>
          <AppText variant="largeTitle" accessibilityRole="header" style={styles.heading}>
            Welcome 
          </AppText>
          <AppText variant="largeTitle" accessibilityRole="header" style={styles.heading}>back</AppText>
          
          <AppText variant="footnote" color="textSecondary">
            {t('signIn.subtitle')}
          </AppText>
        </View>
      </View>

      <View style={styles.form}>
        <TextField
          label="Email address"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (emailError) setEmailError(undefined);
          }}
          error={emailError}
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
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <LegalLine action="signIn" />
        <Button label="Sign in" onPress={submit} disabled={busy} />
      </View>

      <View style={styles.social}>
        <SocialButtons />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm },
  titleBlock: { gap: spacing.sm },
  heading: { maxWidth: '80%' },
  form: { marginTop: spacing.xxl, gap: spacing.lg },
  social: { marginTop: spacing.xxl, alignItems: 'center' },
});
