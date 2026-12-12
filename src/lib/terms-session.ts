import { supabase } from '@/lib/supabase';
import { isCurrent, type AccountScope } from '@/state/account-scope';

export type TermsState = { status: 'checking' | 'unavailable' } | { status: 'required' | 'accepted'; version: string };
export async function termsRequest(scope: AccountScope, version?: string): Promise<unknown> {
  if (!scope.userId || !isCurrent(scope)) throw new Error('terms_unavailable');
  const { data, error } = await supabase.auth.getSession();
  if (error || !isCurrent(scope) || data.session?.user.id !== scope.userId) throw new Error('terms_unavailable');
  const request = version === undefined ? supabase.rpc('terms_status') : supabase.rpc('accept_terms', { p_version: version });
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  scope.signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 10000);
  try {
    const response = await request.setHeader('Authorization', 'Bearer ' + data.session.access_token).abortSignal(cancellation.signal);
    if (!isCurrent(scope) || cancellation.signal.aborted || response.error) throw new Error('terms_unavailable');
    return response.data;
  } finally { clearTimeout(timer); scope.signal.removeEventListener('abort', cancel); }
}

// One coordinator per account generation. Reads and accept callbacks never borrow a later session.
export function termsSession(scope: AccountScope, publish: (state: TermsState) => void, request = termsRequest) {
  let state: TermsState = { status: 'checking' };
  let read = 0, accessEpoch = 0;
  let accepting = false;
  function set(next: TermsState) {
    if (!isCurrent(scope)) return;
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    accessEpoch++;
    state = next;
    publish(next);
  }
  async function refresh() {
    const id = ++read;
    let next: TermsState = { status: 'unavailable' };
    try {
      const data = await request(scope) as { status?: string; version?: string } | null;
      if ((data?.status === 'accepted' || data?.status === 'required') && typeof data.version === 'string' && data.version.trim()) {
        next = { status: data.status, version: data.version };
      }
    } catch { /* Unavailable is deliberately fail closed. */ }
    if (id === read) set(next);
    return state;
  }
  async function accept(version: string) {
    if (!isCurrent(scope) || accepting || state.status !== 'required' || state.version !== version) return false;
    accepting = true;
    ++read;
    let confirmed = false;
    try { await request(scope, version); confirmed = true; } catch { /* Reconcile, never retry an ambiguous write. */ }
    finally { accepting = false; }
    if (!isCurrent(scope)) return false;
    const next = await refresh();
    return confirmed && next.status === 'accepted' && next.version === version;
  }
  function authorize() {
    const epoch = accessEpoch;
    return () => isCurrent(scope) && state.status === 'accepted' && epoch === accessEpoch;
  }
  function recheck() {
    set({ status: 'checking' });
    return refresh();
  }
  return { refresh, recheck, accept, authorize };
}
