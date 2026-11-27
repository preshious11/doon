import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';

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

export type PermissionState = 'granted' | 'denied' | 'undetermined';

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

export function listenNotificationTaps(): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as
      | { pathname?: string; params?: Record<string, string> }
      | undefined;
    if (!data?.pathname) return;
    try {
      router.push({ pathname: data.pathname as never, params: data.params });
    } catch {
      router.navigate('/notifications');
    }
  });
  return () => sub.remove();
}
