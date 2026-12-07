import { currentAccount, isCurrent } from '@/state/account-scope';
import type { ExperienceId, MarketId } from '@/content/setup-options';
import { supabase } from '@/lib/supabase';

import { store, type AssetRow } from './store';

const classOfMarket: Record<MarketId, AssetRow['asset_class']> = {
  forex: 'forex',
  crypto: 'crypto',
  stocks: 'stock',
  indices: 'index',
  commodities: 'commodity',
};
const marketOfClass = Object.fromEntries(Object.entries(classOfMarket).map(([market, cls]) => [cls, market])) as Record<
  AssetRow['asset_class'],
  MarketId
>;

export type NotificationPrefsRow = { signals: boolean; updates: boolean; alerts: boolean; news: boolean };

export type UserState = {
  experience: ExperienceId | null;
  markets: MarketId[];
  platforms: string[];
  watchlist: string[];
  notifications: NotificationPrefsRow;
  onboardingDone: boolean;
  displayName: string;
};

// Saves run one after another, so quick taps can't interleave their delete and insert steps.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(job: () => Promise<unknown>): Promise<void> {
  const account = currentAccount();
  queue = queue.then(() => isCurrent(account) ? job() : undefined).catch(() => undefined);
  return queue as Promise<void>;
}

type WriteResult = PromiseLike<{ error: { message: string } | null }>;

// Every save checks its result and tries once more after a short pause, so a brief network drop does not silently lose a choice.
async function write(userId: string, label: string, run: () => WriteResult): Promise<boolean> {
  const account = currentAccount();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (account.userId !== userId || !isCurrent(account)) return false;
    let error: { message: string } | null;
    try {
      ({ error } = await run());
    } catch (thrown) {
      error = { message: thrown instanceof Error ? thrown.message : 'request failed' };
    }
    if (!error) return isCurrent(account);
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 800));
    else if (__DEV__) console.warn(`[user-sync] ${label} failed: ${error.message}`);
  }
  return false;
}

const platformIdOf = (slug: string) => store.get().platforms.find((platform) => platform.slug === slug)?.id;
const assetIdOf = (symbol: string) => store.get().assets.find((asset) => asset.symbol === symbol)?.id;

export async function loadUserState(userId: string): Promise<UserState> {
  const [profile, markets, platforms, watchlist, settings] = await Promise.all([
    supabase.from('profiles').select('experience_level, onboarding_completed_at, display_name').eq('id', userId).maybeSingle(),
    supabase.from('user_markets').select('asset_class, position, created_at').eq('user_id', userId).order('position').order('created_at'),
    supabase.from('user_platforms').select('platform_id').eq('user_id', userId),
    supabase.from('watchlist_items').select('asset_id, created_at').eq('user_id', userId).order('created_at'),
    supabase.from('notification_settings').select('*').eq('user_id', userId).maybeSingle(),
  ]);
  const firstError = [profile, markets, platforms, watchlist, settings].find((result) => result.error);
  if (firstError?.error) throw new Error(firstError.error.message);

  const { platforms: platformRows, assets } = store.get();
  return {
    experience: (profile.data?.experience_level as ExperienceId | null) ?? null,
    markets: (markets.data ?? [])
      .map((row) => marketOfClass[row.asset_class as AssetRow['asset_class']])
      .filter((market): market is MarketId => Boolean(market)),
    platforms: (platforms.data ?? [])
      .map((row) => platformRows.find((platform) => platform.id === row.platform_id)?.slug)
      .filter((slug): slug is string => Boolean(slug)),
    watchlist: (watchlist.data ?? [])
      .map((row) => assets.find((asset) => asset.id === row.asset_id)?.symbol)
      .filter((symbol): symbol is string => Boolean(symbol)),
    notifications: {
      signals: settings.data?.new_signals ?? true,
      updates: settings.data?.signal_updates ?? true,
      alerts: settings.data?.market_alerts ?? false,
      news: settings.data?.news ?? false,
    },
    onboardingDone: Boolean(profile.data?.onboarding_completed_at),
    displayName: profile.data?.display_name ?? '',
  };
}

// Saved through the same profile update as the other choices. Returns whether it was saved, so the sheet can say so.
export async function saveDisplayName(userId: string, name: string): Promise<boolean> {
  return write(userId, 'display name', () => supabase.from('profiles').update({ display_name: name === '' ? null : name }).eq('id', userId));
}

export async function saveExperience(userId: string, id: ExperienceId) {
  await write(userId, 'experience', () => supabase.from('profiles').update({ experience_level: id }).eq('id', userId));
}

export function saveMarkets(userId: string, markets: MarketId[]) {
  return enqueue(() => writeMarkets(userId, markets));
}

async function writeMarkets(userId: string, markets: MarketId[]) {
  const classes = markets.map((market) => classOfMarket[market]);
  if (classes.length === 0) {
    await write(userId, 'markets', () => supabase.from('user_markets').delete().eq('user_id', userId));
    return;
  }
  const added = await write(userId, 'markets', () =>
    supabase.from('user_markets').upsert(classes.map((asset_class, position) => ({ user_id: userId, asset_class, position })), { onConflict: 'user_id,asset_class' }),
  );
  if (!added) return;
  await write(userId, 'markets cleanup', () => supabase.from('user_markets').delete().eq('user_id', userId).not('asset_class', 'in', `(${classes.join(',')})`));
}

export function savePlatforms(userId: string, slugs: string[]) {
  return enqueue(() => writePlatforms(userId, slugs));
}

async function writePlatforms(userId: string, slugs: string[]) {
  const ids = slugs.map(platformIdOf).filter((id): id is string => Boolean(id));
  if (ids.length === 0) {
    await write(userId, 'platforms', () => supabase.from('user_platforms').delete().eq('user_id', userId));
    return;
  }
  const added = await write(userId, 'platforms', () =>
    supabase.from('user_platforms').upsert(ids.map((platform_id) => ({ user_id: userId, platform_id })), { onConflict: 'user_id,platform_id' }),
  );
  if (!added) return;
  await write(userId, 'platforms cleanup', () => supabase.from('user_platforms').delete().eq('user_id', userId).not('platform_id', 'in', `(${ids.join(',')})`));
}

export function setWatching(userId: string, symbol: string, watching: boolean) {
  return enqueue(() => writeWatching(userId, symbol, watching));
}

async function writeWatching(userId: string, symbol: string, watching: boolean) {
  const assetId = assetIdOf(symbol);
  if (!assetId) return;
  if (watching) {
    await write(userId, 'watchlist add', () => supabase.from('watchlist_items').upsert({ user_id: userId, asset_id: assetId }, { onConflict: 'user_id,asset_id' }));
  } else {
    await write(userId, 'watchlist remove', () => supabase.from('watchlist_items').delete().eq('user_id', userId).eq('asset_id', assetId));
  }
}

export async function saveNotifications(userId: string, prefs: NotificationPrefsRow) {
  await write(userId, 'notification settings', () =>
    supabase
      .from('notification_settings')
      .upsert({ user_id: userId, new_signals: prefs.signals, signal_updates: prefs.updates, market_alerts: prefs.alerts, news: prefs.news }),
  );
}

export async function completeOnboarding(userId: string) {
  await write(userId, 'onboarding', () =>
    supabase.from('profiles').update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: 4 }).eq('id', userId),
  );
}
