import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import type { Database } from './database.generated';
import { currentAccount, isCurrent, type AccountScope } from '@/state/account-scope';

const key = 'doon.push.installation.v1';
type Pending = { id: string; token: string; started: number };
type Binding = { installation: string; capability: string; generation: string; owner: string;
  pending?: Pending; token?: string; renewed?: number; release?: boolean };

let queue = Promise.resolve();
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 255;
const time = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function installation(value: unknown) {
  const { installation, capability, generation } = object(value);
  return text(installation) && text(capability) && text(generation) ? { installation, capability, generation } : null;
}
function requiredText(value: unknown): string {
  if (!text(value)) throw new Error('Push binding operation unavailable');
  return value;
}
function serialize<T>(action: () => Promise<T>): Promise<T> {
  const result = queue.then(action);
  queue = result.then(() => undefined, () => undefined);
  return result;
}
async function read(): Promise<Binding | null> {
  const store = await import('expo-secure-store');
  const raw = await store.getItemAsync(key, { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  if (!raw) return null;
  try {
    const value = object(JSON.parse(raw));
    const binding = installation(value);
    const { owner, token, renewed, release, pending } = value;
    if (!binding || typeof owner !== 'string' || (token !== undefined && !text(token))
        || (renewed !== undefined && !time(renewed)) || (release !== undefined && typeof release !== 'boolean')) return null;
    const decoded: Binding = { ...binding, owner, token, renewed, release };
    if (pending !== undefined) {
      const { id, token, started } = object(pending);
      if (!text(id) || !text(token) || !time(started)) return null;
      decoded.pending = { id, token, started };
    }
    return decoded;
  } catch { return null; }
}
async function save(b: Binding) {
  const store = await import('expo-secure-store');
  await store.setItemAsync(key, JSON.stringify(b), { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}
function params(b: Binding) {
  return { p_installation: b.installation, p_capability: b.capability, p_expected: b.generation };
}
type BindingRpc = Pick<Database['public']['Functions'], 'new_push_installation' | 'push_binding_ack'
  | 'revoke_push_binding' | 'begin_push_enrollment' | 'complete_push_enrollment'>;
async function rpc<N extends keyof BindingRpc>(name: N, args: BindingRpc[N]['Args'], signal?: AbortSignal): Promise<unknown> {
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
  if (generation !== null) {
    b.generation = requiredText(generation); b.token = b.pending.token; b.renewed = Date.now();
    delete b.pending; await save(b);
  }
}
async function release(b: Binding, signal: AbortSignal) {
  b.release = true; await save(b);
  await recover(b, signal);
  const generation = await rpc('revoke_push_binding', params(b), signal);
  const released = { installation: b.installation, capability: b.capability, generation: requiredText(generation), owner: '' };
  await save(released);
  return released;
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
      const binding = installation(issued);
      if (!binding || !isCurrent(account)) return false;
      b = { ...binding, owner: '' }; await save(b);
    }
    if (b.release || (b.owner && b.owner !== account.userId)) {
      b = await release(b, account.signal);
    }
    await recover(b, account.signal);
    if (!isCurrent(account)) return false;
    const age = Date.now() - (b.renewed ?? 0);
    if (!b.pending && b.owner === account.userId && b.token === token && age >= 0 && age < 86400000) return true;
    if (b.pending?.token === token && Date.now() >= b.pending.started && Date.now()-b.pending.started < 300000) return false;
    const id = requiredText(await rpc('begin_push_enrollment', {
      ...params(b), p_token: token, p_platform: Platform.OS,
    }, account.signal));
    b.owner = account.userId; b.pending = { id, token, started: Date.now() }; await save(b);
    if (!isCurrent(account)) return false;
    // The foreground listener is installed before dispatch. The edge returns no proof.
    const { error } = await supabase.functions.invoke('push-challenge', { body: { id, token }, timeout: 8000, signal: account.signal });
    // An ambiguous dispatch leaves the challenge pending for its normal acknowledgement window.
    if (error) return false;
    return false;
  });
}

export function receivePushProof(data: Record<string,unknown>) {
  const account = currentAccount();
  if (!account.userId || data.type !== 'doon.push.verify' || typeof data.proof !== 'string'
    || !/^[a-f0-9]{64}$/.test(data.proof) || typeof data.id !== 'string') return;
  const proof = data.proof;
  void serialize(async () => {
    const b = await read();
    if (!b || b.release || b.owner !== account.userId || !isCurrent(account) || !b.pending || b.pending.id !== data.id) return;
    const generation = await rpc('complete_push_enrollment', { ...params(b), p_id: b.pending.id,
      p_token: b.pending.token, p_proof: proof }, account.signal);
    b.generation = requiredText(generation); b.token = b.pending.token; b.renewed = Date.now();
    delete b.pending; await save(b);
  }).catch(() => undefined);
}
