import { isCurrent, type AccountScope } from '@/state/account-scope';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

import { openingStep, type OsPermission } from '@/lib/notification-permission';
import { supabase } from '@/lib/supabase';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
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

export async function registerPushToken(account: AccountScope): Promise<{ ok: boolean; reason?: string }> {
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
    const tokenRes = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    const token = tokenRes.data;
    if (!token) return { ok: false, reason: 'Unable to retrieve Expo push token.' };
    const device_platform = Platform.OS === 'ios' ? 'ios' : 'android';
    if (!account.userId || !isCurrent(account) || leaving.has(account)) return { ok: false };
    const request = Promise.resolve(supabase
      .from('push_tokens')
      .upsert(
        { user_id: account.userId, token, device_platform, last_seen_at: new Date().toISOString() },
        { onConflict: 'user_id,token' },
      ).abortSignal(account.signal));
    const pending = registrations.get(account) ?? new Set<PromiseLike<unknown>>();
    registrations.set(account, pending);
    pending.add(request);
    const { error } = await request.finally(() => {
      pending.delete(request);
      if (!pending.size) registrations.delete(account);
    });
    if (error) {
      if (__DEV__) console.warn('[push_tokens upsert error]:', error.message);
      return { ok: false, reason: error.message };
    }
    return { ok: isCurrent(account) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Push registration failed.';
    if (__DEV__) console.warn('[registerPushToken error]:', msg);
    return { ok: false, reason: msg };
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

// DOON-103: a disconnected device or an already-submitted request can leave a server
// token behind. Server-side token ownership and revocation must cover that case.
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
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' || signal.aborted) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  if (!token) return;
  // A failed delete would leave the old account's alerts coming to this phone, so it is tried twice before giving up.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!account.userId || !isCurrent(account) || signal.aborted) return;
    const { error } = await supabase.from('push_tokens').delete().eq('user_id', account.userId).eq('token', token).abortSignal(signal);
    if (!error) return;
  }
  throw new Error('Could not unregister device');
}

// A push can only open these screens, and only with plain string parameters. Anything else goes to the notifications list.
const PUSH_ROUTES = new Set(['/signal/[id]', '/news/[id]', '/asset/[symbol]', '/notifications']);

export function listenNotificationTaps(account: AccountScope): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    if (!isCurrent(account)) return;
    const data = response.notification.request.content.data as
      | { pathname?: unknown; params?: unknown }
      | undefined;
    if (typeof data?.pathname !== 'string') return;
    if (!PUSH_ROUTES.has(data.pathname)) {
      router.navigate('/notifications');
      return;
    }
    const raw = data.params && typeof data.params === 'object' ? (data.params as Record<string, unknown>) : {};
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string' && value.length <= 80) params[key] = value;
    }
    try {
      router.push({ pathname: data.pathname as never, params });
    } catch {
      router.navigate('/notifications');
    }
  });
  return () => sub.remove();
}
