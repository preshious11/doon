import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { copyDefaults } from '@/content/copy-defaults';
import { resolveCopy } from '@/lib/copy-core';
import { supabase } from '@/lib/supabase';

// Changed when the saved wording on phones must be thrown away (the old rewritten wording was saved under the previous key).
const CACHE_KEY = 'doon:app-copy-2';

// "cached" is what was stored on this phone last time; "remote" is what the backend returned this session.
let cached: Record<string, string> = {};
let remote: Record<string, string> | undefined;
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Reads the saved copy at once, then refreshes it from the backend in the background. Safe to call more than once. */
export async function loadCopy(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        cached = parsed as Record<string, string>;
        changed();
      }
    }
  } catch {
    // No saved copy yet; the bundled text is used.
  }
  try {
    const { data, error } = await supabase.from('app_copy').select('key, text').eq('locale', 'en');
    if (error || !data) return;
    remote = Object.fromEntries(
      data
        .filter((row: { key: string; text: string }) => typeof row.key === 'string' && typeof row.text === 'string')
        .map((row: { key: string; text: string }) => [row.key, row.text]),
    );
    changed();
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(remote)).catch(() => undefined);
  } catch {
    // Offline: keep what we have.
  }
}

export function copy(key: string, vars?: Record<string, string | number>): string {
  return resolveCopy(key, { remote, cached, defaults: copyDefaults }, vars);
}

/** Use in a component so it redraws when new copy arrives. */
export function useCopy(): typeof copy {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
    () => version,
  );
  return copy;
}
