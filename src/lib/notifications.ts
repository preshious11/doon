import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, AppState, Linking, Platform } from 'react-native';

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
export const CHANNEL_SIGNALS = 'signals';
export const CHANNEL_ALERTS = 'alerts';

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
    });
    await Notifications.setNotificationChannelAsync(CHANNEL_ALERTS, {
      name: 'Market alerts',
      description: 'Sharp moves and major economic events',
      importance: AndroidImportance.HIGH,
    });
  } catch {
    // Channels are best effort; the default channel still receives pushes.
  }
}

export type PermissionState ='granted' | 'denied' | 'undetermined';

export async function getNotificationPermission(): Promise<PermissionState> {
  if (Platform.OS === 'web') return 'denied';
  const { status } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}

export async function registerPushToken(userId: string): Promise<{ ok: boolean; reason?: string }> {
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
    const { error } = await supabase
      .from('push_tokens')
      .upsert(
        { user_id: userId, token, device_platform, last_seen_at: new Date().toISOString() },
        { onConflict: 'user_id,token' },
      );
    if (error) {
      if (__DEV__) console.warn('[push_tokens upsert error]:', error.message);
      return { ok: false, reason: error.message };
    }
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Push registration failed.';
    if (__DEV__) console.warn('[registerPushToken error]:', msg);
    return { ok: false, reason: msg };
  }
}

export async function requestNotificationPermission(userId?: string): Promise<PermissionState> {
  if (Platform.OS === 'web') return 'denied';
  try {
    await ensureNotificationChannels();
    const { status } = await Notifications.requestPermissionsAsync();
    if (status === 'granted') {
      if (userId) await registerPushToken(userId);
      return 'granted';
    }
    return status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

// Some phones block notifications for a new app by default and never show the system permission dialog. So the app asks
// for itself: a short explanation, then the system request, and if the phone still refuses it opens this app's notification
// settings so the person can switch them on.
const PROMPT_SNOOZE_KEY = 'doon:notification-prompt-snoozed-until';
const SNOOZE_MS = 24 * 60 * 60 * 1000;
let prompting = false;
// The system dialog and the settings screen both send the app to the background and back. That return must not start a second prompt.
let lastFlowEndedAt = 0;
const COOLDOWN_MS = 30000;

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

export async function promptForNotifications(userId: string): Promise<void> {
  if (Platform.OS === 'web' || prompting || Date.now() - lastFlowEndedAt < COOLDOWN_MS) return;
  if ((await getNotificationPermission()) === 'granted') {
    await registerPushToken(userId);
    return;
  }
  // Returning from the phone's settings, Android can take a moment to report a permission that was just switched on.
  await new Promise((resolve) => setTimeout(resolve, 900));
  if ((await getNotificationPermission()) === 'granted') {
    await registerPushToken(userId);
    return;
  }
  try {
    const until = Number((await AsyncStorage.getItem(PROMPT_SNOOZE_KEY)) ?? '0');
    if (Date.now() < until) return;
  } catch {
    // Without storage we simply ask.
  }
  // Look again right before asking: the app may have gone to the background, another prompt may have started, or the
  // permission may have just been switched on.
  if (prompting || AppState.currentState !== 'active' || Date.now() - lastFlowEndedAt < COOLDOWN_MS) return;
  if ((await getNotificationPermission()) === 'granted') {
    await registerPushToken(userId);
    return;
  }
  prompting = true;
  const finish = () => {
    prompting = false;
    lastFlowEndedAt = Date.now();
  };
  Alert.alert(
    'Turn on notifications?',
    'Doon alerts you when a trade setup is ready to enter and when a target or stop is hit. Notifications are off for Doon right now.',
    [
      {
        text: 'Not now',
        style: 'cancel',
        onPress: () => {
          AsyncStorage.setItem(PROMPT_SNOOZE_KEY, String(Date.now() + SNOOZE_MS)).catch(() => undefined);
          finish();
        },
      },
      {
        text: 'Turn on',
        onPress: () => {
          requestNotificationPermission(userId)
            .then((state) => {
              if (state === 'granted') return undefined;
              // Sent to settings: do not ask again for a few hours if they come back without switching it on.
              AsyncStorage.setItem(PROMPT_SNOOZE_KEY, String(Date.now() + 6 * 60 * 60 * 1000)).catch(() => undefined);
              return openNotificationSettings();
            })
            .catch(() => undefined)
            .finally(finish);
        },
      },
    ],
    { cancelable: false },
  );
}

// Remove this device's push token for the account that is signing out, so the next person on the device does not
// receive that account's signals and alerts.
export async function unregisterPushToken(userId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  if (!token) return;
  await supabase.from('push_tokens').delete().eq('user_id', userId).eq('token', token);
}

// A push can only open these screens, and only with plain string parameters. Anything else goes to the notifications list.
const PUSH_ROUTES = new Set(['/signal/[id]', '/news/[id]', '/asset/[symbol]', '/notifications']);

export function listenNotificationTaps(): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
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
