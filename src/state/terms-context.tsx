import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { addNetworkStateListener } from 'expo-network';
import { supabase } from '@/lib/supabase';
import { termsSession, type TermsState } from '@/lib/terms-session';
import { useAuth } from './auth-context';
import { isCurrent, type AccountScope } from './account-scope';

type TermsValue = { state: TermsState; refresh: () => Promise<TermsState>; accept: (version: string) => Promise<boolean>; authorize: () => () => boolean };
const Context = createContext<TermsValue | null>(null);
const checking: TermsState = { status: 'checking' };
export function TermsProvider({ children }: { children: ReactNode }) {
  const { account, session } = useAuth();
  // Reset account state without remounting device-local theme/haptics providers below us.
  const [owned, setOwned] = useState<{ owner: AccountScope | null; state: TermsState }>({ owner: null, state: { status: 'checking' } });
  const state: TermsState = owned.owner === account ? owned.state : checking;
  const coordinator = useMemo(() => termsSession(account, next => setOwned({ owner: account, state: next })), [account]);
  useEffect(() => {
    if (!account.userId) return;
    let disposed = false;
    const refresh = () => { if (!disposed && isCurrent(account)) void coordinator.refresh(); };
    const recheck = () => { if (!disposed && isCurrent(account)) void coordinator.recheck(); };
    refresh();
    const foreground = AppState.addEventListener('change', next => { if (next === 'active') recheck(); });
    const network = addNetworkStateListener(next => { if (next.isConnected) recheck(); });
    const channel = supabase.channel('terms-' + account.generation)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_flags', filter: 'key=eq.terms_version' }, recheck)
      .subscribe(status => { if (status === 'SUBSCRIBED') recheck(); });
    const timer = setInterval(refresh, 60000);
    return () => { disposed = true; foreground.remove(); network.remove(); clearInterval(timer); void supabase.removeChannel(channel); };
  }, [account, coordinator, session?.access_token]);
  const value = useMemo(() => ({ state, ...coordinator }), [state, coordinator]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useTerms() {
  const value = useContext(Context);
  if (!value) throw new Error('TermsProvider missing');
  return value;
}
