// One lifetime per login, including when the same person signs back in.
export type AccountScope = Readonly<{ userId: string | null; generation: number; signal: AbortSignal }>;
let lifetime = new AbortController();
let active: AccountScope = { userId: null, generation: 0, signal: lifetime.signal };

export function currentAccount() { return active; }

export function switchAccount(userId: string | null) {
  if (active.userId !== userId) {
    lifetime.abort();
    lifetime = new AbortController();
    active = { userId, generation: active.generation + 1, signal: lifetime.signal };
  }
  return active;
}

export function isCurrent(scope: AccountScope) { return active === scope; }

// Serialize session replacements with the final identity check and SDK sign-out.
// The push cleanup runs outside this queue so an account switch can supersede it.
let transition = Promise.resolve();
export function authTransition<T>(action: () => Promise<T>): Promise<T> {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('doon:auth-transition', action);
  }
  const result = transition.then(action);
  transition = result.then(() => undefined, () => undefined);
  return result;
}

export function personalKey(scope: AccountScope, name: string) {
  if (!scope.userId) throw new Error('Personal storage requires a signed-in account');
  return 'account:' + encodeURIComponent(scope.userId) + ':' + name;
}
