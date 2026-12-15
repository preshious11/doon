import { isCurrent, type AccountScope } from './account-scope';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { ExperienceId, MarketId, PlatformId } from '@/content/setup-options';
import { prefs } from '@/data/prefs';
import { touch } from '@/data/live';
import { preferenceSession, type PreferencePatch, type SaveResult, type SaveStatus, type UserState } from '@/data/user-sync';
import { Alert } from 'react-native';
import { useAuth } from '@/state/auth-context';
import { useData } from '@/state/data-context';
import { setHapticsEnabled } from '@/utils/haptics';

type SetupState = {
  revision: number;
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
  loadFailed: boolean;
  onboardingDone: boolean;
};

export type ThemePreference = 'light' | 'dark' | 'system';

export type NotificationPrefs = { signals: boolean; updates: boolean; alerts: boolean; news: boolean };

type SetupContextValue = SetupState & {
  pending: boolean;
  saveStatus: SaveStatus | 'idle' | 'pending';
  setExperience: (id: ExperienceId) => Promise<SaveResult>;
  toggleMarket: (id: MarketId) => Promise<SaveResult>;
  togglePlatform: (id: PlatformId) => Promise<SaveResult>;
  toggleWatch: (symbol: string) => Promise<SaveResult>;
  setEmail: (email: string) => void;
  setDisplayName: (name: string) => Promise<boolean>;
  setMarkets: (ids: MarketId[], revision?: number) => Promise<SaveResult>;
  setPlatforms: (ids: PlatformId[], revision?: number) => Promise<SaveResult>;
  setTheme: (theme: ThemePreference) => void;
  setNotification: (key: keyof NotificationPrefs, value: boolean) => Promise<SaveResult>;
  // Several switches at once, saved together (one switch can control more than one setting).
  setNotifications: (patch: Partial<NotificationPrefs>) => Promise<SaveResult>;
  setHapticsOn: (value: boolean) => void;
  finishOnboarding: () => Promise<SaveResult>;
};

const SetupContext = createContext<SetupContextValue | null>(null);

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const initial: SetupState = {
  revision: 0,
  email: '',
  displayName: '',
  experience: null,
  markets: [],
  platforms: [],
  watchlist: [],
  theme: 'system',
  notifications: { signals: true, updates: true, alerts: true, news: false },
  hapticsOn: true,
  loaded: false,
  loadFailed: false,
  onboardingDone: false,
};

export function SetupProvider({ children }: { children: ReactNode }) {
  const { account } = useAuth();
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [hapticsOn, setDeviceHaptics] = useState(true);
  const setHapticsOn = useCallback((enabled: boolean) => {
    setHapticsEnabled(enabled);
    setDeviceHaptics(enabled);
  }, []);
  return <AccountSetup key={account.generation} account={account} theme={theme} setTheme={setTheme}
    hapticsOn={hapticsOn} setHapticsOn={setHapticsOn}>{children}</AccountSetup>;
}

function AccountSetup({ children, account, theme, setTheme, hapticsOn, setHapticsOn }:
  Pick<SetupContextValue, 'theme' | 'setTheme' | 'hapticsOn' | 'setHapticsOn'> &
  { children: ReactNode; account: AccountScope }) {
  const { session } = useAuth();
  const { status, refreshVersion } = useData();
  const userId = account.userId;
  const [state, setState] = useState<SetupState>(initial);
  useEffect(() => {
    if (isCurrent(account)) prefs.joinedAt = session?.user.created_at ?? '';
  }, [account, session?.user.created_at]);
  const accept = useCallback((saved: UserState) => {
    if (!isCurrent(account)) return;
    Object.assign(prefs, { platformSlugs: saved.platforms, levelId: saved.experience ?? '',
      markets: saved.markets });
    touch();
    setState(s => ({ ...s, ...saved, loaded: true, loadFailed: false }));
  }, [account]);
  const coordinator = useMemo(() => preferenceSession(account, accept), [account, accept]);
  const [pending, setPending] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus | 'idle' | 'pending'>('idle');
  useEffect(() => {
    // Own-account preferences can load while terms block the product catalogue.
    if (!userId || (status !== 'ready' && status !== 'idle')) return;
    void coordinator.refresh().catch(() => {
      if (isCurrent(account)) setState(s => ({ ...s, loadFailed: true }));
    });
  }, [account, userId, status, refreshVersion, coordinator]);

  const save = useCallback(async (patch: PreferencePatch | ((s: UserState) => PreferencePatch), completing = false, expected?: number) => {
    if (!isCurrent(account)) return { status: 'obsolete' as const };
    setPending(n => n + 1);
    setSaveStatus('pending');
    const result = await coordinator.mutate(patch, completing, expected);
    if (!isCurrent(account)) return { status: 'obsolete' as const };
    setPending(n => n - 1);
    setSaveStatus(result.status);
    if (result.status !== 'success' && result.status !== 'obsolete') {
      Alert.alert(result.status === 'conflict' ? 'Preferences changed' : 'Preferences were not confirmed',
        result.status === 'conflict' ? 'Your latest saved preferences are shown. Review them before saving again.'
          : 'Check your connection and review your preferences before trying again.');
    }
    return result;
  }, [account, coordinator]);
  const setExperience = useCallback((experience: ExperienceId) => save({ experience }), [save]);
  const setMarkets = useCallback((markets: MarketId[], revision?: number) => save({ markets }, false, revision), [save]);
  const setPlatforms = useCallback((platforms: PlatformId[], revision?: number) => save({ platforms }, false, revision), [save]);
  const toggleMarket = useCallback((id: MarketId) => save(s => ({ markets: toggle(s.markets, id) })), [save]);
  const togglePlatform = useCallback((id: PlatformId) => save(s => ({ platforms: toggle(s.platforms, id) })), [save]);
  const toggleWatch = useCallback((symbol: string) => save(s => ({ watchlist: toggle(s.watchlist, symbol) })), [save]);
  const setNotifications = useCallback((notifications: Partial<NotificationPrefs>) => save({ notifications }), [save]);
  const setNotification = useCallback((key: keyof NotificationPrefs, value: boolean) => setNotifications({ [key]: value }), [setNotifications]);
  const setDisplayName = useCallback(async (displayName: string) => (await save({ displayName })).status === 'success', [save]);
  const finishOnboarding = useCallback(() => save(s => ({
    ...(s.experience ? { experience: s.experience } : {}), markets: s.markets, platforms: s.platforms,
    watchlist: s.watchlist, notifications: s.notifications, completeOnboarding: true,
  }), true), [save]);
  const setEmail = useCallback((email: string) => {
    if (isCurrent(account)) setState(s => ({ ...s, email }));
  }, [account]);

  const value = useMemo(
    () => ({
      ...state, email: session?.user.email ?? state.email, theme, hapticsOn, pending: pending > 0, saveStatus,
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
    [state, session?.user.email, theme, hapticsOn, pending, saveStatus, setExperience, toggleMarket, togglePlatform, toggleWatch, setEmail, setMarkets, setPlatforms, setTheme, setDisplayName, setNotification, setNotifications, setHapticsOn, finishOnboarding],
  );

  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupContextValue {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error('useSetup must be used inside SetupProvider');
  return ctx;
}
