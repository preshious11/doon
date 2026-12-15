import { enrollPushEndpoint, relinquishPushBinding } from '@/lib/push-binding';
import { isCurrent, type AccountScope } from '@/state/account-scope';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

import { openingStep, type OsPermission } from '@/lib/notification-permission';


if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async notification => {
      const data = notification.request.content.data;
      const challenge = data?.type === 'doon.push.verify';
      return {
        shouldShowBanner: !challenge,
        shouldShowList: !challenge,
        shouldPlaySound: !challenge,
        shouldSetBadge: false,
      };
    },
  });
}

// Android groups notifications into channels the user can switch on or off. Android 13+ also only shows the
// permission prompt once a channel exists, so these are created before permission is requested.
// Android fixes a channel's sound when it is first created, so the channels that carry the Doon sound have new ids.
export const CHANNEL_SIGNALS = 'signals-v2';
export const CHANNEL_ALERTS = 'alerts-v2';
const DOON_SOUND = 'alert.wav';

export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'General',
      importance: AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync(CHANNEL_SIGNALS, {
      name: 'Signals',
      description: 'New signals and target or stop updates for your watchlist',
      importance: AndroidImportance.HIGH,
      sound: DOON_SOUND,
    });
    await Notifications.setNotificationChannelAsync(CHANNEL_ALERTS, {
      name: 'Market alerts',
      description: 'Sharp moves and major economic events',
      importance: AndroidImportance.HIGH,
      sound: DOON_SOUND,
    });
  } catch {
    // Channels are best effort; the default channel still receives pushes.
  }
}

export type PermissionState ='granted' | 'denied' | 'undetermined';

const leaving = new Set<AccountScope>();
const registrations = new Map<AccountScope, Set<PromiseLike<unknown>>>();

export async function registerPushToken(account: AccountScope, devicePushToken?: Notifications.DevicePushToken): Promise<{ ok: boolean; reason?: string }> {
  if (Platform.OS === 'web') return { ok: false, reason: 'Push notifications are not supported on web.' };
  if (Constants.appOwnership === 'expo' && Platform.OS === 'android') {
    return {
      ok: false,
      reason: 'Android remote push notifications require an EAS/APK build with google-services.json (not supported in Expo Go).',
    };
  }
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return { ok: false, reason: 'Notification permission not granted.' };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken });
    const token = tokenRes.data;
    if (!token) return { ok: false, reason: 'Unable to retrieve Expo push token.' };

    if (!account.userId || !isCurrent(account) || leaving.has(account)) return { ok: false };
    const request = enrollPushEndpoint(account, token);
    const pending = registrations.get(account) ?? new Set<PromiseLike<unknown>>();
    registrations.set(account, pending);
    pending.add(request);
    const verified = await request.finally(() => {
      pending.delete(request);
      if (!pending.size) registrations.delete(account);
    });
    return { ok: verified && isCurrent(account) };
  } catch {
    return { ok: false, reason: 'Push verification unavailable.' };
  }
}

export async function requestNotificationPermission(account: AccountScope): Promise<PermissionState> {
  if (Platform.OS === 'web') return 'denied';
  try {
    await ensureNotificationChannels();
    if (!isCurrent(account)) return 'undetermined';
    const { status } = await Notifications.requestPermissionsAsync();
    if (status === 'granted') {
      if (isCurrent(account)) await registerPushToken(account);
      return 'granted';
    }
    return status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

// Asking: Doon's own sheet first, once per install (see notification-permission.ts for the rules). Allow asks the system
// straight away. Settings is opened only from Profile > Notifications, never after Allow.
const SHEET_SHOWN_KEY = 'doon:notification-sheet-shown';

export async function getPermissionDetails(): Promise<OsPermission> {
  if (Platform.OS === 'web') return { status: 'denied', canAskAgain: false };
  try {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    return { status: status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined', canAskAgain: canAskAgain !== false };
  } catch {
    return { status: 'undetermined', canAskAgain: true };
  }
}

export async function wasPermissionSheetShown(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SHEET_SHOWN_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function markPermissionSheetShown(): Promise<void> {
  await AsyncStorage.setItem(SHEET_SHOWN_KEY, '1').catch(() => undefined);
}

export async function openNotificationSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    const packageName = Constants.expoConfig?.android?.package;
    if (packageName) {
      try {
        await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
          { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
        ]);
        return;
      } catch {
        // Fall through to the general app settings.
      }
    }
  }
  await Linking.openSettings().catch(() => undefined);
}

/** Called when Home opens. Registers the device if allowed, or asks with the phone's own dialog the first time only. */
export async function maybeShowPermissionSheet(account: AccountScope): Promise<void> {
  if (Platform.OS === 'web') return;
  await ensureNotificationChannels();
  const step = openingStep(await getPermissionDetails(), await wasPermissionSheetShown());
  if (!isCurrent(account)) return;
  if (step === 'register') await registerPushToken(account);
  else if (step === 'ask_system_now') {
    await markPermissionSheetShown();
    await requestNotificationPermission(account);
  }
}

// Authentication has a bounded cleanup budget. Unacknowledged revocation is retried on reconnect.
export async function signOutAfterPushCleanup(account: AccountScope, signOut: () => Promise<void>, timeoutMs = 3000): Promise<void> {
  if (!account.userId || !isCurrent(account) || leaving.has(account)) throw new Error('Account changed');
  leaving.add(account);
  const cleanup = new AbortController();
  const cancel = () => cleanup.abort();
  const cancelled = new Promise<void>(resolve => cleanup.signal.addEventListener('abort', () => resolve(), { once: true }));
  account.signal.addEventListener('abort', cancel);
  const deadline = setTimeout(cancel, timeoutMs);
  try {
    const work = async () => {
      await Promise.allSettled(registrations.get(account) ?? []);
      if (!cleanup.signal.aborted) await removeDeviceToken(account, cleanup.signal);
    };
    await Promise.race([cancelled, work().catch(() => undefined)]);
    if (!isCurrent(account)) throw new Error('Account changed');
    await signOut();
  } finally {
    clearTimeout(deadline);
    account.signal.removeEventListener('abort', cancel);
    cancel();
    leaving.delete(account);
  }
}

async function removeDeviceToken(account: AccountScope, signal: AbortSignal) {
  if (Platform.OS === 'web' || (Platform.OS === 'android' && Constants.appOwnership === 'expo')) return;
  await relinquishPushBinding(account, signal);
}

// A push can only open these screens, and only with plain string parameters. Anything else goes to the notifications list.
function pushRoute(value: unknown) {
  if (!value || typeof value !== 'object' || !('pathname' in value) || typeof value.pathname !== 'string') return null;
  const params = 'params' in value ? value.params : null;
  const valid = (part: unknown): part is string => typeof part === 'string' && part.length > 0 && part.length <= 80;
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    if (value.pathname === '/signal/[id]' && 'id' in params && valid(params.id)) {
      return { pathname: '/signal/[id]' as const, params: { id: params.id } };
    }
    if (value.pathname === '/news/[id]' && 'id' in params && valid(params.id)) {
      return { pathname: '/news/[id]' as const, params: { id: params.id } };
    }
    if (value.pathname === '/asset/[symbol]' && 'symbol' in params && valid(params.symbol)) {
      return { pathname: '/asset/[symbol]' as const, params: { symbol: params.symbol } };
    }
  }
  return '/notifications' as const;
}

export function listenNotificationTaps(account: AccountScope, allowed = () => true): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    if (!isCurrent(account) || !allowed()) return;
    const route = pushRoute(response.notification.request.content.data);
    if (route === null) return;
    try {
      if (route === '/notifications') router.navigate(route);
      else router.push(route);
    } catch {
      router.navigate('/notifications');
    }
  });
  return () => sub.remove();
}
