import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { ExperienceId, MarketId, PlatformId } from '@/content/setup-options';
import { prefs } from '@/data/prefs';
import {
  completeOnboarding,
  loadUserState,
  saveDisplayName,
  saveExperience,
  saveMarkets,
  saveNotifications,
  savePlatforms,
  setWatching,
} from '@/data/user-sync';
import { useAuth } from '@/state/auth-context';
import { useData } from '@/state/data-context';
import { setHapticsEnabled } from '@/utils/haptics';

type SetupState = {
  email: string;
  displayName: string;
  experience: ExperienceId | null;
  markets: MarketId[];
  platforms: PlatformId[];
  watchlist: string[];
  theme: ThemePreference;
  notifications: NotificationPrefs;
  hapticsOn: boolean;
  loaded: boolean;
  onboardingDone: boolean;
  owner: string | null;
};

export type ThemePreference = 'light' | 'dark' | 'system';

export type NotificationPrefs = { signals: boolean; updates: boolean; alerts: boolean; news: boolean };

type SetupContextValue = SetupState & {
  setExperience: (id: ExperienceId) => void;
  toggleMarket: (id: MarketId) => void;
  togglePlatform: (id: PlatformId) => void;
  toggleWatch: (symbol: string) => void;
  setEmail: (email: string) => void;
  setDisplayName: (name: string) => Promise<boolean>;
  setMarkets: (ids: MarketId[]) => void;
  setPlatforms: (ids: PlatformId[]) => void;
  setTheme: (theme: ThemePreference) => void;
  setNotification: (key: keyof NotificationPrefs, value: boolean) => void;
  // Several switches at once, saved together (one switch can control more than one setting).
  setNotifications: (patch: Partial<NotificationPrefs>) => void;
  setHapticsOn: (value: boolean) => void;
  finishOnboarding: () => void;
};

const SetupContext = createContext<SetupContextValue | null>(null);

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const initial: SetupState = {
  email: '',
  displayName: '',
  experience: null,
  markets: [],
  platforms: [],
  watchlist: [],
  theme: 'system',
  notifications: { signals: true, updates: true, alerts: false, news: false },
  hapticsOn: true,
  loaded: false,
  onboardingDone: false,
  owner: null,
};

export function SetupProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { status, refreshVersion } = useData();
  const userId = session?.user.id;
  const [stored, setState] = useState<SetupState>(initial);
  // Choices belong to one account. When the account changes they read as empty until that account's own load lands.
  const state = useMemo(
    () => (stored.owner === (userId ?? null) ? stored : { ...initial, theme: stored.theme, hapticsOn: stored.hapticsOn }),
    [stored, userId],
  );
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });

  useEffect(() => {
    if (!userId || status !== 'ready') return;
    let cancelled = false;
    loadUserState(userId)
      .then((saved) => {
        if (cancelled) return;
        prefs.platformSlugs = saved.platforms;
        prefs.levelId = saved.experience ?? '';
        prefs.joinedAt = session?.user.created_at ?? '';
        prefs.markets = saved.markets;
        setState((s) => ({
          ...s,
          email: session?.user.email ?? s.email,
          displayName: saved.displayName,
          experience: saved.experience,
          markets: saved.markets,
          platforms: saved.platforms,
          watchlist: saved.watchlist,
          notifications: saved.notifications,
          onboardingDone: saved.onboardingDone,
          loaded: true,
          owner: userId,
        }));
      })
      .catch(() => !cancelled && setState((s) => ({ ...s, loaded: true, owner: userId })));
    return () => {
      cancelled = true;
    };
  }, [userId, status, refreshVersion, session?.user.email, session?.user.created_at]);

  const setHapticsOn = useCallback((hapticsOn: boolean) => {
    setHapticsEnabled(hapticsOn);
    setState((s) => ({ ...s, hapticsOn }));
  }, []);

  const setExperience = useCallback(
    (id: ExperienceId) => {
      prefs.levelId = id;
      setState((s) => ({ ...s, experience: id }));
      if (userId) saveExperience(userId, id).catch(() => undefined);
    },
    [userId],
  );
  const setMarkets = useCallback(
    (markets: MarketId[]) => {
      setState((s) => ({ ...s, markets }));
      if (userId) saveMarkets(userId, markets);
    },
    [userId],
  );
  const setPlatforms = useCallback(
    (platforms: PlatformId[]) => {
      prefs.platformSlugs = platforms;
      setState((s) => ({ ...s, platforms }));
      if (userId) savePlatforms(userId, platforms);
    },
    [userId],
  );
  const toggleMarket = useCallback((id: MarketId) => setMarkets(toggle(latest.current.markets, id)), [setMarkets]);
  const togglePlatform = useCallback((id: PlatformId) => setPlatforms(toggle(latest.current.platforms, id)), [setPlatforms]);
  const toggleWatch = useCallback(
    (symbol: string) => {
      const watching = !latest.current.watchlist.includes(symbol);
      setState((s) => ({ ...s, watchlist: toggle(s.watchlist, symbol) }));
      if (userId) setWatching(userId, symbol, watching);
    },
    [userId],
  );
  const finishOnboarding = useCallback(() => {
    setState((s) => ({ ...s, onboardingDone: true }));
    if (userId) completeOnboarding(userId).catch(() => undefined);
  }, [userId]);

  const setDisplayName = useCallback(
    async (name: string) => {
      if (!userId) return false;
      const saved = await saveDisplayName(userId, name).catch(() => false);
      if (saved) setState((s) => ({ ...s, displayName: name }));
      return saved;
    },
    [userId],
  );
  const setEmail = useCallback((email: string) => setState((s) => ({ ...s, email })), []);
  const setTheme = useCallback((theme: ThemePreference) => setState((s) => ({ ...s, theme })), []);
  const setNotifications = useCallback(
    (patch: Partial<NotificationPrefs>) => {
      const next = { ...latest.current.notifications, ...patch };
      // Keep the latest value at once so a second change made straight away starts from this one, not from the old state.
      latest.current = { ...latest.current, notifications: next };
      setState((s) => ({ ...s, notifications: next }));
      if (userId) saveNotifications(userId, next).catch(() => undefined);
    },
    [userId],
  );
  const setNotification = useCallback((key: keyof NotificationPrefs, value: boolean) => setNotifications({ [key]: value }), [setNotifications]);

  const value = useMemo(
    () => ({
      ...state,
      setExperience,
      toggleMarket,
      togglePlatform,
      toggleWatch,
      setEmail,
      setDisplayName,
      setMarkets,
      setPlatforms,
      setTheme,
      setNotification,
      setNotifications,
      setHapticsOn,
      finishOnboarding,
    }),
    [state, setExperience, toggleMarket, togglePlatform, toggleWatch, setEmail, setMarkets, setPlatforms, setTheme, setDisplayName, setNotification, setNotifications, setHapticsOn, finishOnboarding],
  );

  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupContextValue {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error('useSetup must be used inside SetupProvider');
  return ctx;
}
