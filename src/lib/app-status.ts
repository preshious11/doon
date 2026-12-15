import Constants from 'expo-constants';

import { supabase } from '@/lib/supabase';

export type AppStatus = { maintenance: boolean; minVersion: string };

export const appVersion = (): string => Constants.expoConfig?.version ?? '0.0.0';

/** Reads the two switches. Any failure means "carry on": a broken status call must never lock people out. */
export async function loadAppStatus(): Promise<AppStatus | null> {
  try {
    const { data, error } = await supabase.rpc('app_status');
    if (error || !data || typeof data !== 'object' || Array.isArray(data)
        || typeof data.maintenance !== 'boolean' || typeof data.min_version !== 'string'
        || !/^\d+\.\d+\.\d+$/.test(data.min_version)) return null;
    return { maintenance: data.maintenance, minVersion: data.min_version };
  } catch {
    return null;
  }
}
