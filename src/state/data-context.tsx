import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { applyStored, startLive, stopLive, touch } from '@/data/live';
import { listenNotificationTaps, registerPushToken } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { loadCatalogue, store } from '@/data/store';
import { useAuth } from '@/state/auth-context';

type DataStatus = 'idle' | 'loading' | 'ready' | 'error';

type DataContextValue = { status: DataStatus; refreshVersion: number; reload: () => void; refresh: () => Promise<void> };

const DataContext = createContext<DataContextValue | null>(null);

const shownReady = (status: DataStatus, signedIn: boolean) => signedIn && status === 'ready';

export function DataProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const signedIn = Boolean(session);
  const [status, setStatus] = useState<DataStatus>('idle');
  const [attempt, setAttempt] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    if (!signedIn) {
      stopLive();
      store.clear();
      return;
    }
    let cancelled = false;
    loadCatalogue()
      .then(() => {
        if (cancelled) return;
        startLive(store.get().assets);
        setStatus('ready');
      })
      .catch(() => !cancelled && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, [signedIn, attempt]);

  // Signals, news and alerts are pushed to the app as they change, so the lists never go stale.
  const ready = shownReady(status, signedIn);
  useEffect(() => {
    if (!ready || !session?.user.id) return;
    registerPushToken(session.user.id);
    return listenNotificationTaps();
  }, [ready, session?.user.id]);

  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadCatalogue().then(touch).catch(() => undefined);
      }, 500);
    };
    const channel = supabase.channel('catalogue');
    ['signals', 'signal_events', 'news_articles', 'market_alerts', 'lessons'].forEach((table) =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh),
    );
    // Cached prices stored by backend jobs arrive via Supabase Realtime for all asset classes.
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'latest_prices' }, (payload) => {
      const row = payload.new as { asset_id?: string; price?: number; change_24h_pct?: number | null };
      if (!row?.asset_id || row.price === undefined) return;
      const asset = store.get().assets.find((entry) => entry.id === row.asset_id);
      if (asset) applyStored(asset.symbol, Number(row.price), row.change_24h_pct == null ? null : Number(row.change_24h_pct));
    });
    channel.subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [ready]);

  const reload = useCallback(() => {
    setStatus('idle');
    setAttempt((current) => current + 1);
  }, []);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    await loadCatalogue();
    startLive(store.get().assets);
    touch();
    setRefreshVersion((current) => current + 1);
  }, [signedIn]);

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
