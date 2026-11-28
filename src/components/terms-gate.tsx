import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { privacyPolicy, termsOfUse, type LegalDocument } from '@/data/legal';
import { store } from '@/data/store';
import { needsTermsAcceptance } from '@/lib/terms';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/state/auth-context';
import { spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type Status = 'checking' | 'needed' | 'accepted';

// Everyone who signs in, by email, Google or Apple, new or existing, must accept the current Terms and Privacy policy once.
// The accepted version is stored on their profile, so changing the version in the backend asks everyone again.
export function TermsGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const current = store.get().flags.find((flag) => flag.key === 'terms_version')?.value;
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase
      .from('profiles')
      .select('terms_version')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        // If the check cannot be made, do not lock the person out; it runs again next launch.
        setStatus(!error && needsTermsAcceptance(data?.terms_version, current) ? 'needed' : 'accepted');
      });
    return () => {
      cancelled = true;
    };
  }, [userId, current]);

  if (!userId) return <>{children}</>;
  if (status === 'checking') return null;
  if (status === 'needed' && current) return <AcceptTerms version={current} onAccepted={() => setStatus('accepted')} />;
  return <>{children}</>;
}

function AcceptTerms({ version, onAccepted }: { version: string; onAccepted: () => void }) {
  const styles = useStyles();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const accept = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const { error: failed } = await supabase.rpc('accept_terms', { p_version: version });
    setBusy(false);
    if (failed) {
      setError('We could not save that. Check your connection and try again.');
      return;
    }
    onAccepted();
  }, [busy, version, onAccepted]);

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          {error ? (
            <AppText variant="footnote" color="negativeText" accessibilityRole="alert">
              {error}
            </AppText>
          ) : null}
          <Button label="Accept and continue" onPress={accept} disabled={busy} />
          <PressableFeedback accessibilityRole="button" accessibilityLabel="Sign out" onPress={() => void signOut()} style={styles.signOut}>
            <AppText variant="footnoteMedium" color="textSecondary">
              Sign out
            </AppText>
          </PressableFeedback>
        </View>
      }>
      <View style={styles.stack}>
        <AppText variant="title" accessibilityRole="header">
          Terms of use and Privacy policy
        </AppText>
        <AppText variant="subheadMedium" color="textSecondary">
          Read these and accept them to use Doon. Signals are information, not financial advice.
        </AppText>
        <Document title="Terms of use" document={termsOfUse} />
        <Document title="Privacy policy" document={privacyPolicy} />
      </View>
    </Screen>
  );
}

function Document({ title, document }: { title: string; document: LegalDocument }) {
  const styles = useStyles();
  return (
    <View style={styles.document}>
      <AppText variant="headlineMedium" accessibilityRole="header">
        {title}
      </AppText>
      <AppText variant="footnote" color="textTertiary">
        {document.updated}
      </AppText>
      {document.sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <AppText variant="bodyMedium">{section.heading}</AppText>
          <AppText variant="subheadMedium" color="textSecondary">
            {section.body}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles(() => ({
  stack: { gap: spacing.xxl },
  document: { gap: spacing.lg },
  section: { gap: spacing.sm },
  footer: { gap: spacing.md, alignItems: 'stretch' },
  signOut: { alignItems: 'center', justifyContent: 'center', minHeight: spacing.huge },
}));
