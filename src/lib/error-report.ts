import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

// Crash and error reports, with nothing about the person: only the error text, the stack, the platform and the app version, each capped.
// No account, no email, no signal, no money. Sent to the report_app_error function in our own database; no outside service.
let installed = false;
let sending = false;

export function describeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack };
  try {
    return { message: typeof error === 'string' ? error : JSON.stringify(error) };
  } catch {
    return { message: 'Unknown error' };
  }
}

export function reportError(error: unknown, screen?: string): void {
  if (sending) return; // never loop on a failing report
  sending = true;
  const { message, stack } = describeError(error);
  Promise.resolve(
    supabase.rpc('report_app_error', { p_message: message.slice(0, 500), p_stack: stack?.slice(0, 2000) ?? null, p_screen: screen ?? null, p_platform: Platform.OS, p_version: Constants.expoConfig?.version ?? null }),
  )
    .catch(() => undefined)
    .finally(() => {
      sending = false;
    });
}

/** Sends uncaught JavaScript errors, then lets the normal handler run so the app behaves as before. */
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  const utils = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (!utils) return;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, fatal) => {
    reportError(error);
    previous(error, fatal);
  });
}
