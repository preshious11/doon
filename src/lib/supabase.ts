import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import 'react-native-url-polyfill/auto';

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

const authStorage = {
  getItem: async (storageKey: string): Promise<string | null> => {
    if (isServer) return null;
    const secure = getSecureStore();
    if (secure) {
      try {
        const value = await secure.getItemAsync(storageKey);
        if (value !== null) return value;
      } catch {
        // Fall through to AsyncStorage if SecureStore is unavailable on this binary.
      }
    }
    return AsyncStorage.getItem(storageKey);
  },
  setItem: async (storageKey: string, value: string): Promise<void> => {
    if (isServer) return;
    const secure = getSecureStore();
    if (secure) {
      try {
        await secure.setItemAsync(storageKey, value);
        await AsyncStorage.removeItem(storageKey).catch(() => undefined);
        return;
      } catch {
        // Fall back to AsyncStorage if value exceeds SecureStore limit or module is unavailable.
      }
    }
    await AsyncStorage.setItem(storageKey, value);
  },
  removeItem: async (storageKey: string): Promise<void> => {
    if (isServer) return;
    const secure = getSecureStore();
    if (secure) {
      await secure.deleteItemAsync(storageKey).catch(() => undefined);
    }
    await AsyncStorage.removeItem(storageKey);
  },
};

export const supabase = createClient(url, key, {
  auth: {
    storage: authStorage,
    autoRefreshToken: !isServer,
    persistSession: !isServer,
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'pkce',
  },
});
