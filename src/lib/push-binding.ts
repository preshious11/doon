import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { currentAccount, isCurrent, type AccountScope } from '@/state/account-scope';

const key = 'doon.push.installation.v1';
type Pending = { id: string; token: string; started: number };
type Binding = { installation: string; capability: string; generation: string; owner: string;
  pending?: Pending; token?: string; renewed?: number; release?: boolean };

let queue = Promise.resolve();
function serialize<T>(action: () => Promise<T>): Promise<T> {
  const result = queue.then(action);
  queue = result.then(() => undefined, () => undefined);
  return result;
}
async function read(): Promise<Binding | null> {
  const store = await import('expo-secure-store');
  const raw = await store.getItemAsync(key, { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  return raw ? JSON.parse(raw) as Binding : null;
}
async function save(b: Binding) {
  const store = await import('expo-secure-store');
  await store.setItemAsync(key, JSON.stringify(b), { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}
function params(b: Binding) {
  return { p_installation: b.installation, p_capability: b.capability, p_expected: b.generation };
}
async function rpc(name: string, args: Record<string,unknown>, signal?: AbortSignal) {
  const cancel = new AbortController();
  const abort = () => cancel.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 8000);
  try {
    const { data, error } = await supabase.rpc(name, args).abortSignal(cancel.signal);
    if (error) throw new Error('Push binding operation unavailable');
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
async function recover(b: Binding, signal: AbortSignal) {
  if (!b.pending) return;
  const generation = await rpc('push_binding_ack', { ...params(b), p_action: b.pending.id }, signal);
  if (generation) {
    b.generation = generation; b.token = b.pending.token; b.renewed = Date.now();
    delete b.pending; await save(b);
  }
}
async function release(b: Binding, signal: AbortSignal) {
  b.release = true; await save(b);
  await recover(b, signal);
  const generation = await rpc('revoke_push_binding', params(b), signal);
  await save({ installation: b.installation, capability: b.capability, generation, owner: '' });
}

export function relinquishPushBinding(account: AccountScope, signal: AbortSignal) {
  return serialize(async () => {
    const b = await read();
    if (b && isCurrent(account) && !signal.aborted && b.owner === account.userId) await release(b, signal);
  });
}

export function leavePushAccount(account: AccountScope) {
  if (Platform.OS === 'web' || !account.userId) return;
  // Persist the intent even when the old session has already disappeared.
  void serialize(async () => {
    const b = await read();
    if (b && b.owner === account.userId) { b.release = true; await save(b); }
  }).catch(() => undefined);
}

export function retryPushRelease(account: AccountScope) {
  if (Platform.OS === 'web') return;
  void serialize(async () => {
    const b = await read();
    if (b && isCurrent(account) && (b.release || (b.owner && b.owner !== account.userId))) {
      await release(b, account.signal);
    }
  }).catch(() => undefined);
}

export function enrollPushEndpoint(account: AccountScope, token: string) {
  return serialize(async () => {
    if (!account.userId || !isCurrent(account)) return false;
    let b = await read();
    if (!b) {
      const issued = await rpc('new_push_installation', {}, account.signal);
      b = { ...issued, owner: '' } as Binding; await save(b);
    }
    if (b.release || (b.owner && b.owner !== account.userId)) {
      await release(b, account.signal);
      b = (await read())!;
    }
    await recover(b, account.signal);
    if (!isCurrent(account)) return false;
    const age = Date.now() - (b.renewed ?? 0);
    if (!b.pending && b.owner === account.userId && b.token === token && age >= 0 && age < 86400000) return true;
    if (b.pending?.token === token && Date.now() >= b.pending.started && Date.now()-b.pending.started < 300000) return false;
    const id = await rpc('begin_push_enrollment', {
      ...params(b), p_token: token, p_platform: Platform.OS,
    }, account.signal);
    b.owner = account.userId; b.pending = { id, token, started: Date.now() }; await save(b);
    if (!isCurrent(account)) return false;
    // The foreground listener is installed before dispatch. The edge returns no proof.
    await supabase.functions.invoke('push-challenge', { body: { id, token }, timeout: 8000, signal: account.signal });
    return false;
  });
}

export function receivePushProof(data: Record<string,unknown>) {
  const account = currentAccount();
  if (!account.userId || data.type !== 'doon.push.verify' || typeof data.proof !== 'string'
    || !/^[a-f0-9]{64}$/.test(data.proof) || typeof data.id !== 'string') return;
  void serialize(async () => {
    const b = await read();
    if (!b || b.release || b.owner !== account.userId || !isCurrent(account) || !b.pending || b.pending.id !== data.id) return;
    const generation = await rpc('complete_push_enrollment', { ...params(b), p_id: b.pending.id,
      p_token: b.pending.token, p_proof: data.proof }, account.signal);
    b.generation = generation; b.token = b.pending.token; b.renewed = Date.now();
    delete b.pending; await save(b);
  }).catch(() => undefined);
}
