import { Linking } from 'react-native';

// Links come from feeds and database rows, so they are checked before opening: web links must be https, and a broker app link
// may use its own scheme but never one that dials, texts, launches an Android intent or runs script.
const BLOCKED_APP_SCHEMES = new Set(['javascript', 'data', 'file', 'content', 'intent', 'tel', 'sms', 'smsto', 'mms', 'mailto', 'market', 'blob', 'about', 'vbscript']);

export function schemeOf(url: string): string | null {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  return match ? match[1].toLowerCase() : null;
}

export function isSafeWebUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    return new URL(url.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeAppUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  const scheme = schemeOf(url);
  if (!scheme || scheme === 'http' || scheme === 'https') return false;
  return !BLOCKED_APP_SCHEMES.has(scheme) && /^[a-z][a-z0-9+.-]*:\/\//i.test(url.trim());
}

export async function openWebUrl(url: string | null | undefined): Promise<boolean> {
  if (!isSafeWebUrl(url)) return false;
  await Linking.openURL(url.trim()).catch(() => undefined);
  return true;
}
