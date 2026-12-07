import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { TermsModal } from '@/components/terms-modal';
import { store } from '@/data/store';
import { useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import { declineAction, termsGateMode, type TermsGateMode } from '@/lib/terms';
import { useAuth } from '@/state/auth-context';
import { createStyles } from '@/theme/theme-context';

type Check = { status: 'checking' } | { status: 'done'; mode: TermsGateMode };

// After sign-in, anyone who has not accepted the current Terms and Privacy policy is asked, once:
//   new      an account made a moment ago through Google or Apple: the same agreement as the sign-up screen. Declining signs out and
//            removes that half-made account.
//   returning someone who already had an account and never accepted this version. Declining signs out and keeps the account.
// Normal sign-ins of people who accepted never see this. Changing app_flags.terms_version asks everyone again.
export function TermsGate({ children, authRoute }: { children: ReactNode; authRoute: boolean }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const createdAt = session?.user.created_at;
  const current = store.get().flags.find((flag) => flag.key === 'terms_version')?.value;
  const [check, setCheck] = useState<Check>({ status: 'checking' });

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
        setCheck({ status: 'done', mode: error ? 'none' : termsGateMode(data?.terms_version, current, createdAt) });
      }, () => {
        if (!cancelled) setCheck({ status: 'done', mode: 'none' });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, current, createdAt]);

  if (!userId || authRoute) return <>{children}</>;
  if (check.status === 'checking') return null;
  if (check.mode !== 'none') return <GateScreen mode={check.mode} onAccepted={() => setCheck({ status: 'done', mode: 'none' })} />;
  return <>{children}</>;
}

function GateScreen({ mode, onAccepted }: { mode: Exclude<TermsGateMode, 'none'>; onAccepted: () => void }) {
  const t = useCopy();
  const styles = useStyles();
  const { signOut, deleteAccount } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const accept = useCallback(
    async (version: string) => {
      if (busy) return;
      setBusy(true);
      setError(undefined);
      let failed: unknown = null;
      try {
        ({ error: failed } = await supabase.rpc('accept_terms', { p_version: version }));
      } catch (caught) {
        failed = caught;
      }
      setBusy(false);
      if (failed) {
        setError(t('legal.saveError'));
        return;
      }
      onAccepted();
    },
    [busy, onAccepted, t],
  );

  const decline = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    // Only a brand-new account, made in this sign-up, is removed. Someone who already had an account is signed out and kept.
    try {
      if (declineAction(mode) === 'delete_account') {
        const removed = await deleteAccount();
        if (removed.error) await signOut();
      } else {
        await signOut();
      }
    } catch {
      setError('Could not finish signing out. Please try again.');
    } finally {
      setBusy(false);
    }
  }, [busy, mode, deleteAccount, signOut]);

  return (
    <View style={styles.root}>
      <TermsModal visible mode={mode === 'new' ? 'signUp' : 'returning'} busy={busy} error={error} onAccept={accept} onDecline={decline} />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
}));
