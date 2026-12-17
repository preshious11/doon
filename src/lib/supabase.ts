import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.generated';
import { Platform } from 'react-native';
import 'react-native-url-polyfill/auto';
import { authTransition } from '@/state/account-scope';

type PublicSchema = Database['public'];
type MobileRpc = 'accept_terms' | 'account_preferences' | 'app_status' | 'begin_push_enrollment'
  | 'complete_push_enrollment' | 'current_legal' | 'delete_my_account' | 'export_my_data'
  | 'market_data_state' | 'new_push_installation' | 'push_binding_ack' | 'quiet_market_summary'
  | 'report_app_error' | 'revoke_push_binding' | 'terms_status';
type MobileDatabase = { public: Omit<PublicSchema, 'Functions'> & { Functions: Pick<PublicSchema['Functions'], MobileRpc> } };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';

const isServer = Platform.OS === 'web' && typeof window === 'undefined';

function getSecureStore(): typeof import('expo-secure-store') | null {
  if (Platform.OS === 'web') return null;
  // An app build made before expo-secure-store was added has no native side for it. Ask first, so that build falls back to
  // AsyncStorage quietly instead of throwing on every read.
  if (!requireOptionalNativeModule('ExpoSecureStore')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store') as typeof import('expo-secure-store');
  } catch {
    return null;
  }
}

// The session (with its refresh token) lives in the device's encrypted store. A session can be larger than one secure-store
// value is meant to hold, so it is split into chunks instead of falling back to plain storage. Plain AsyncStorage is used
// only on a build that has no secure-store native module at all (an old development build).
const CHUNK = 1800;

const authStorage = {
  getItem: async (storageKey: string): Promise<string | null> => {
    if (isServer) return null;
    const secure = getSecureStore();
    if (!secure) return AsyncStorage.getItem(storageKey);
    try {
      const count = Number((await secure.getItemAsync(`${storageKey}.n`)) ?? '0');
      if (count > 0) {
        const parts: string[] = [];
        for (let i = 0; i < count; i += 1) {
          const part = await secure.getItemAsync(`${storageKey}.${i}`);
          if (part === null) return null;
          parts.push(part);
        }
        return parts.join('');
      }
      // A session saved by an older version of the app, as a single value.
      const legacy = await secure.getItemAsync(storageKey);
      if (legacy !== null) return legacy;
    } catch {
      return null;
    }
    // A session an older build kept in plain storage: hand it over once, then it is moved into the encrypted store.
    return AsyncStorage.getItem(storageKey);
  },
  setItem: async (storageKey: string, value: string): Promise<void> => {
    if (isServer) return;
    const secure = getSecureStore();
    if (!secure) {
      await AsyncStorage.setItem(storageKey, value);
      return;
    }
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    const previous = Number((await secure.getItemAsync(`${storageKey}.n`).catch(() => null)) ?? '0');
    for (let i = 0; i < parts.length; i += 1) await secure.setItemAsync(`${storageKey}.${i}`, parts[i]);
    await secure.setItemAsync(`${storageKey}.n`, String(parts.length));
    for (let i = parts.length; i < previous; i += 1) await secure.deleteItemAsync(`${storageKey}.${i}`).catch(() => undefined);
    await secure.deleteItemAsync(storageKey).catch(() => undefined);
    await AsyncStorage.removeItem(storageKey).catch(() => undefined);
  },
  removeItem: async (storageKey: string): Promise<void> => {
    if (isServer) return;
    const secure = getSecureStore();
    if (secure) {
      const count = Number((await secure.getItemAsync(`${storageKey}.n`).catch(() => null)) ?? '0');
      for (let i = 0; i < count; i += 1) await secure.deleteItemAsync(`${storageKey}.${i}`).catch(() => undefined);
      await secure.deleteItemAsync(`${storageKey}.n`).catch(() => undefined);
      await secure.deleteItemAsync(storageKey).catch(() => undefined);
    }
    await AsyncStorage.removeItem(storageKey);
  },
};

export const supabase = createClient<MobileDatabase>(url, key, {
  auth: {
    storage: authStorage,
    autoRefreshToken: !isServer,
    persistSession: !isServer,
    detectSessionInUrl: Platform.OS === 'web',
    skipAutoInitialize: Platform.OS === 'web' && !isServer,
    flowType: 'pkce',
  },
});

// Web OAuth callbacks replace the session during SDK initialization.
export const webAuthReady = Platform.OS === 'web' && !isServer
  ? authTransition(() => supabase.auth.initialize())
  : undefined;
