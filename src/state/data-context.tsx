import { isCurrent } from './account-scope';
import { receivePushProof, retryPushRelease } from '@/lib/push-binding';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Notifications from 'expo-notifications';
import { addNetworkStateListener } from 'expo-network';
import { AppState, Platform } from 'react-native';

import { applyStored, startLive, stopLive, touch } from '@/data/live';
import {
  ensureNotificationChannels,
  getPermissionDetails,
  listenNotificationTaps,
  registerPushToken,
} from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { loadCatalogue, store } from '@/data/store';
import { useAuth } from '@/state/auth-context';
import { useTerms } from './terms-context';

type DataStatus = 'idle' | 'loading' | 'ready' | 'error';

type DataContextValue = { status: DataStatus; refreshVersion: number; reload: () => void; refresh: () => Promise<void> };

const DataContext = createContext<DataContextValue | null>(null);

const shownReady = (status: DataStatus, signedIn: boolean) => signedIn && status === 'ready';

export function DataProvider({ children }: { children: ReactNode }) {
  const { account, ready: authReady } = useAuth();
  const { state: terms, authorize } = useTerms();
  const signedIn = Boolean(account.userId) && terms.status === 'accepted';
  const [loadState, setLoadState] = useState<{ status: DataStatus; owner: typeof account | null }>({ status: 'idle', owner: null });
  // A result belongs to the account that loaded it; after the account changes it reads as not loaded until the new load lands.
  const status: DataStatus = loadState.owner === account ? loadState.status : 'idle';
  const setStatus = useCallback((next: DataStatus) => setLoadState({ status: next, owner: account }), [account]);
  const [attempt, setAttempt] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  useEffect(() => {
    if (!signedIn) { store.clear(); stopLive(); touch(); }
  }, [signedIn]);
  useEffect(() => {
    if (!authReady || Platform.OS === 'web') return;
    retryPushRelease(account);
    const network = addNetworkStateListener(state => { if (state.isConnected) retryPushRelease(account); });
    const proofs = !account.userId ? null : Notifications.addNotificationReceivedListener(event => {
      if (event.request.content.data) receivePushProof(event.request.content.data);
    });
    const sub = AppState.addEventListener('change', next => { if (next === 'active') retryPushRelease(account); });
    return () => { sub.remove(); network.remove(); proofs?.remove(); };
  }, [account, authReady]);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    const allowed = authorize();
    loadCatalogue(account, allowed)
      .then(() => {
        if (cancelled || !allowed()) return;
        startLive(store.get().assets);
        setStatus('ready');
      })
      .catch(() => !cancelled && isCurrent(account) && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, [account, signedIn, attempt, setStatus, authorize, terms]);

  // Signals, news and alerts are pushed to the app as they change, so the lists never go stale.
  const ready = shownReady(status, signedIn);
  useEffect(() => {
    if (!ready || !account.userId) return;
    const allowed = authorize();
    // Register this device whenever notifications are allowed (also after the person switches them on in their phone's
    // settings). Asking for permission is not done here: Home shows Doon's own sheet once.
    const check = () => {
      void ensureNotificationChannels()
        .then(getPermissionDetails)
        .then((os) => (allowed() && os.status === 'granted' ? registerPushToken(account) : undefined))
        .catch(() => undefined);
    };
    check();
    const rotation = Platform.OS === 'web' ? null : Notifications.addPushTokenListener(token => {
      if (allowed()) void registerPushToken(account, token);
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    const stopTaps = listenNotificationTaps(account, allowed);
    return () => {
      appState.remove();
      rotation?.remove();
      stopTaps();
    };
  }, [ready, account, authorize, terms]);

  useEffect(() => {
    if (!ready) return;
    const allowed = authorize();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (disposed || !allowed()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void loadCatalogue(account, allowed).then(() => {
          if (disposed || !allowed()) return;
          startLive(store.get().assets);
          setRefreshVersion(current => current + 1);
        }).catch(() => undefined);
      }, 500);
    };
    const channel = supabase.channel('catalogue-' + account.generation);
    ['signals', 'signal_events', 'news_articles', 'market_alerts', 'lessons'].forEach((table) =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh),
    );
    // Cached prices stored by backend jobs arrive via Supabase Realtime for all asset classes.
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'latest_prices' }, (payload) => {
      if (disposed || !allowed()) return;
      const row = payload.new as { asset_id?: string; price?: number; change_24h_pct?: number | null; fetched_at?: string; is_sample?: boolean };
      if (!row?.asset_id || row.price === undefined) return;
      const asset = store.get().assets.find((entry) => entry.id === row.asset_id);
      if (asset) {
        asset.latest_prices = {
          price: Number(row.price),
          change_24h_pct: row.change_24h_pct == null ? asset.latest_prices?.change_24h_pct ?? null : Number(row.change_24h_pct),
          fetched_at: row.fetched_at ?? asset.latest_prices?.fetched_at ?? null,
          is_sample: row.is_sample ?? false,
        };
        applyStored(asset.symbol, Number(row.price), asset.latest_prices.change_24h_pct, asset.latest_prices.fetched_at);
      }
    });
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') refresh();
    });
    // Reconcile missed updates after suspension or a dropped Realtime connection.
    // Realtime and foreground triggers handle live changes; this is catch-up only.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const reconnect = addNetworkStateListener(state => { if (state.isConnected) refresh(); });
    const reconciliation = setInterval(refresh, 300000);
    // A push that arrives while the app is open also refreshes the list, so it shows up with the banner.
    const pushArrived = Platform.OS === 'web' ? null : Notifications.addNotificationReceivedListener(event => { if (event.request.content.data?.type !== 'doon.push.verify') refresh(); });
    return () => {
      disposed = true;
      pushArrived?.remove();
      if (timer) clearTimeout(timer);
      clearInterval(reconciliation);
      foreground.remove();
      reconnect.remove();
      supabase.removeChannel(channel);
    };
  }, [ready, account, authorize, terms]);

  const reload = useCallback(() => {
    setStatus('idle');
    setAttempt((current) => current + 1);
  }, [setStatus]);

  const refresh = useCallback(async () => {
    if (!signedIn || !isCurrent(account)) return;
    const allowed = authorize();
    await loadCatalogue(account, allowed);
    if (!allowed()) return;
    startLive(store.get().assets);
    touch();
    setRefreshVersion((current) => current + 1);
  }, [signedIn, account, authorize]);

  // Signed out means nothing to load; signed in and not yet loaded reads as loading.
  const shown: DataStatus = !signedIn ? 'idle' : status === 'idle' ? 'loading' : status;
  const value = useMemo(() => ({ status: shown, refreshVersion, reload, refresh }), [shown, refreshVersion, reload, refresh]);
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}
