import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Share, View } from 'react-native';
import { router } from 'expo-router';
import { TermsAgreement } from '@/components/terms-agreement';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import { formatAccountExport } from '@/lib/account-export';
import { declineAction, termsGateMode } from '@/lib/terms';
import { isCurrent } from '@/state/account-scope';
import { useAuth } from '@/state/auth-context';
import { useTerms } from '@/state/terms-context';
import { useSetup } from '@/state/setup-context';
import { createStyles } from '@/theme/theme-context';

export function TermsGate({ children, authRoute }: { children: ReactNode; authRoute: boolean }) {
  const { account } = useAuth();
  const { state } = useTerms();
  if (!account.userId || authRoute || state.status === 'accepted') return <>{children}</>;
  return <GateScreen key={account.generation + ':' + ('version' in state ? state.version : state.status)} />;
}

function GateScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { account, session, signOut, deleteAccount } = useAuth();
  const { state, accept: saveAcceptance, refresh } = useTerms();
  const { loaded, loadFailed } = useSetup();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mode = termsGateMode(null, 'version' in state ? state.version : undefined, session?.user.created_at);
  const accept = useCallback(async (version: string) => {
    if (busy || !isCurrent(account)) return;
    setBusy(true);
    const saved = await saveAcceptance(version);
    if (!isCurrent(account)) return;
    setBusy(false);
    if (!saved) setError(t('legal.saveError'));
  }, [account, busy, saveAcceptance, t]);
  const run = async (action: () => Promise<unknown>) => {
    if (busy || !isCurrent(account)) return;
    setBusy(true); setError(undefined);
    try { await action(); } catch { if (isCurrent(account)) setError('Could not complete this request. Please try again.'); }
    finally { if (isCurrent(account)) setBusy(false); }
  };
  const remove = async () => { const result = await deleteAccount(); if (result.error) throw new Error('account_unavailable'); };
  const decline = () => run(async () => {
    if (declineAction(mode) === 'delete_account') {
      try { await remove(); } catch { if (isCurrent(account)) await signOut(); }
    } else await signOut();
  });
  const exportData = () => run(async () => {
    const { data, error: authError } = await supabase.auth.getSession();
    if (authError || !isCurrent(account) || data.session?.user.id !== account.userId) return;
    const response = await supabase.rpc('export_my_data').setHeader('Authorization', 'Bearer ' + data.session.access_token).abortSignal(account.signal);
    if (!isCurrent(account)) return;
    if (response.error || !account.userId) throw new Error('export_unavailable');
    await Share.share({ message: formatAccountExport(response.data, account.userId) });
  });
  return <View style={styles.root}>
    {state.status === 'required' ? <TermsAgreement key={state.version} mode={mode === 'new' ? 'signUp' : 'returning'}
      busy={busy} error={error} onAccept={accept} onDecline={decline} /> : <View style={styles.status}>
      {state.status === 'checking' ? <ActivityIndicator /> : <AppText>{t('legal.loadError')}</AppText>}
      {error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
      <Button label={t('legal.retry')} disabled={busy} onPress={() => run(refresh)} />
    </View>}
    <View style={styles.recovery}>
      <Button label="Read terms" disabled={busy} onPress={() => router.push('/terms')} />
      <Button label="Read privacy policy" disabled={busy} onPress={() => router.push('/privacy')} />
      <Button label="Download my data" disabled={busy} onPress={exportData} />
      <Button label="Notification preferences" disabled={busy || !loaded || loadFailed} onPress={() => router.push('/notifications-sheet')} />
      <Button label="Sign out" disabled={busy} onPress={() => run(signOut)} />
      <Button label="Delete account" disabled={busy} onPress={() => Alert.alert('Delete account?', 'This permanently removes your account and personal data.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Delete account', style: 'destructive', onPress: () => { void run(remove); } },
      ])} />
    </View>
  </View>;
}
const useStyles = createStyles(colors => ({
  root: { flex: 1, backgroundColor: colors.background, padding: 16 },
  status: { flex: 1, justifyContent: 'center', gap: 12 },
  recovery: { gap: 6, paddingVertical: 12 },
}));
