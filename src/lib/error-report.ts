import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

let installed = false;
let sending = false;

function reportError(fatal?: boolean): void {
  if (sending) return; // never loop on a failing report
  sending = true;
  Promise.resolve(
    supabase.rpc('report_app_error', {
      p_message: fatal === true ? 'js_fatal' : 'js_uncaught',
      p_platform: Platform.OS,
    }),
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
    reportError(fatal);
    previous(error, fatal);
  });
}
