import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import 'react-native-url-polyfill/auto';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';

const isServer = Platform.OS === 'web' && typeof window === 'undefined';

const authStorage = {
  getItem: async (storageKey: string): Promise<string | null> => {
    if (isServer) return null;
    return AsyncStorage.getItem(storageKey);
  },
  setItem: async (storageKey: string, value: string): Promise<void> => {
    if (isServer) return;
    await AsyncStorage.setItem(storageKey, value);
  },
  removeItem: async (storageKey: string): Promise<void> => {
    if (isServer) return;
    await AsyncStorage.removeItem(storageKey);
  },
};

export const supabase = createClient(url, key, {
  auth: {
    storage: authStorage,
    autoRefreshToken: !isServer,
    persistSession: !isServer,
    detectSessionInUrl: false,
  },
});
