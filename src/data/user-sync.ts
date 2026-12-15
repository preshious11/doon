import { isCurrent, type AccountScope } from '@/state/account-scope';
import type { ExperienceId, MarketId } from '@/content/setup-options';
import { supabase } from '@/lib/supabase';
import type { Json } from '@/lib/database.generated';

export type NotificationPrefsRow = { signals: boolean; updates: boolean; alerts: boolean; news: boolean };
export type UserState = {
  revision: number; experience: ExperienceId | null; markets: MarketId[]; platforms: string[];
  watchlist: string[]; notifications: NotificationPrefsRow; onboardingDone: boolean; displayName: string;
};
export type PreferencePatch = Partial<Pick<UserState, 'experience' | 'markets' | 'platforms' | 'watchlist' | 'displayName'>> & {
  notifications?: Partial<NotificationPrefsRow>; completeOnboarding?: true;
};
export type SaveStatus = 'success' | 'conflict' | 'failed' | 'invalid' | 'obsolete';
export type SaveResult = { status: SaveStatus; snapshot?: UserState };
type Reply = { status: string; snapshot?: UserState };
const classes: Record<string,string> = { stocks: 'stock', indices: 'index', commodities: 'commodity' };
const markets = new Map<string, MarketId>([['stock','stocks'], ['index','indices'], ['commodity','commodities'],
  ['crypto','crypto'], ['forex','forex']]);
const experiences = new Set<ExperienceId>(['starting','consistent','experienced','expert']);
const jsonObject = (value: Json | undefined) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const stringList = (value: Json | undefined): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

function decodePreferences(value: Json): Reply {
  const reply = jsonObject(value);
  const status = reply?.status;
  if (status === 'invalid' || status === 'failed' || status === 'unauthorized' || status === 'unavailable') return { status };
  if (status !== 'success' && status !== 'conflict') throw new Error('preferences_unavailable');
  const snapshot = jsonObject(reply?.snapshot);
  const notifications = jsonObject(snapshot?.notifications);
  if (!snapshot || !notifications) throw new Error('preferences_unavailable');
  const { revision, experience, markets: classes, platforms, watchlist, onboardingDone, displayName } = snapshot;
  const { signals, updates, alerts, news } = notifications;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
      || (experience !== null && (typeof experience !== 'string' || !experiences.has(experience as ExperienceId)))
      || !stringList(classes) || !stringList(platforms) || !stringList(watchlist)
      || typeof onboardingDone !== 'boolean' || typeof displayName !== 'string'
      || typeof signals !== 'boolean' || typeof updates !== 'boolean' || typeof alerts !== 'boolean' || typeof news !== 'boolean') {
    throw new Error('preferences_unavailable');
  }
  const selected = classes.map(value => markets.get(value));
  if (selected.some(value => value === undefined)) throw new Error('preferences_unavailable');
  return { status, snapshot: { revision, experience: experience as ExperienceId | null,
    markets: selected.filter((value): value is MarketId => value !== undefined), platforms, watchlist, onboardingDone, displayName,
    notifications: { signals, updates, alerts, news } } };
}

export async function requestPreferences(scope: AccountScope, patch?: PreferencePatch, revision?: number): Promise<Reply> {
  if (!scope.userId || !isCurrent(scope)) return { status: 'obsolete' };
  const { data: auth, error: authError } = await supabase.auth.getSession();
  if (authError || !isCurrent(scope) || auth.session?.user.id !== scope.userId) return { status: 'obsolete' };
  const encoded = patch ? { ...patch, ...(patch.markets ? { markets: patch.markets.map(m => classes[m] ?? m) } : {}) } : null;
  const { data, error } = await supabase.rpc('account_preferences', { p_patch: encoded, p_expected: revision })
    .setHeader('Authorization', 'Bearer ' + auth.session.access_token).abortSignal(scope.signal);
  if (!isCurrent(scope)) return { status: 'obsolete' };
  if (error || !data) throw new Error('preferences_unavailable');
  return decodePreferences(data);
}

// One coordinator per account generation. All server replies pass through this boundary.
export function preferenceSession(
  scope: AccountScope,
  publish: (snapshot: UserState) => void,
  transport = requestPreferences,
) {
  let current: UserState | undefined;
  let queue = Promise.resolve();
  let epoch = 0;
  let read = 0;
  let pending = 0;
  let blocked = false;
  let failures = 0;
  const accept = (reply: Reply) => {
    if (!isCurrent(scope) || !reply.snapshot) return;
    if (current && reply.snapshot.revision < current.revision) return;
    current = reply.snapshot;
    publish(current);
  };
  async function refresh() {
    const started = epoch, request = ++read;
    const superseded = () => !isCurrent(scope) || pending > 0 || started !== epoch || request !== read;
    let reply: Reply;
    try { reply = await transport(scope); }
    catch { if (superseded()) return; throw new Error('preferences_unavailable'); }
    if (superseded()) return;
    if (!reply.snapshot) throw new Error('preferences_unavailable');
    accept(reply);
  }
  function mutate(patch: PreferencePatch | ((state: UserState) => PreferencePatch), completing = false, expected?: number): Promise<SaveResult> {
    if (!isCurrent(scope)) return Promise.resolve({ status: 'obsolete' });
    epoch++;
    pending++;
    const priorFailures = failures;
    let result: SaveResult = { status: 'failed' };
    const operation = queue.then(async () => {
      if (!isCurrent(scope)) { result = { status: 'obsolete' }; return; }
      if (priorFailures !== failures || (completing && blocked)) return;
      if (!current) return;
      try {
        const reply = await transport(scope, typeof patch === 'function' ? patch(current) : patch, expected ?? current.revision);
        if (!isCurrent(scope)) { result = { status: 'obsolete' }; return; }
        accept(reply);
        if (reply.status === 'success') {
          blocked = false;
          result = { status: 'success' };
        } else {
          result = { status: reply.status === 'conflict' ? 'conflict' : reply.status === 'invalid' ? 'invalid' : 'failed', snapshot: reply.snapshot };
        }
      } catch {
        // Completion is ambiguous. Read canonical state, without replaying the mutation.
        try { accept(await transport(scope)); } catch { current = undefined; }
      }
    }).finally(() => {
      pending--;
      if (result.status !== 'success' && result.status !== 'obsolete') { blocked = true; failures++; }
    });
    queue = operation.catch(() => undefined);
    return operation.then(() => result);
  }
  return { refresh, mutate };
}
