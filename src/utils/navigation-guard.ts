import { router } from 'expo-router';

// A double tap must not open the same screen twice or go back two screens. Every navigation call passes through here: an
// identical call made again within a short window is ignored. (Different calls in a row, such as dismiss then replace, are not
// affected because they differ.)
const FORWARD_WINDOW_MS = 700;
const BACK_WINDOW_MS = 450;

type Method = 'push' | 'navigate' | 'replace' | 'back' | 'dismiss' | 'dismissAll' | 'dismissTo';
const FORWARD: Method[] = ['push', 'navigate', 'replace', 'dismissTo'];
const BACKWARD: Method[] = ['back', 'dismiss', 'dismissAll'];

let installed = false;
const lastCall = new Map<string, number>();

function keyFor(method: string, args: unknown[]): string {
  try {
    return `${method}:${JSON.stringify(args)}`;
  } catch {
    return method;
  }
}

export function installNavigationGuard(): void {
  if (installed) return;
  installed = true;
  const target = router as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of [...FORWARD, ...BACKWARD] as Method[]) {
    const original = target[method];
    if (typeof original !== 'function') continue;
    const windowMs = BACKWARD.includes(method) ? BACK_WINDOW_MS : FORWARD_WINDOW_MS;
    target[method] = (...args: unknown[]) => {
      const key = keyFor(method, args);
      const now = Date.now();
      const previous = lastCall.get(key);
      if (previous !== undefined && now - previous < windowMs) return undefined;
      lastCall.set(key, now);
      if (lastCall.size > 50) {
        for (const [k, at] of lastCall) if (now - at > 5000) lastCall.delete(k);
      }
      return original.apply(router, args);
    };
  }
}

installNavigationGuard();
