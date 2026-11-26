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

export type NotificationPrefsRow = { signals: boolean; updates: boolean; alerts: boolean };

export type UserState = {
  experience: ExperienceId | null;
  markets: MarketId[];
  platforms: string[];
  watchlist: string[];
  notifications: NotificationPrefsRow;
  onboardingDone: boolean;
};

// Saves run one after another, so quick taps can't interleave their delete and insert steps.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(job: () => Promise<unknown>): Promise<void> {
  queue = queue.then(job).catch(() => undefined);
  return queue as Promise<void>;
}

const platformIdOf = (slug: string) => store.get().platforms.find((platform) => platform.slug === slug)?.id;
const assetIdOf = (symbol: string) => store.get().assets.find((asset) => asset.symbol === symbol)?.id;

export async function loadUserState(userId: string): Promise<UserState> {
  const [profile, markets, platforms, watchlist, settings] = await Promise.all([
    supabase.from('profiles').select('experience_level, onboarding_completed_at').eq('id', userId).maybeSingle(),
    supabase.from('user_markets').select('asset_class').eq('user_id', userId),
    supabase.from('user_platforms').select('platform_id').eq('user_id', userId),
    supabase.from('watchlist_items').select('asset_id, created_at').eq('user_id', userId).order('created_at'),
    supabase.from('notification_settings').select('*').eq('user_id', userId).maybeSingle(),
  ]);
  const firstError = [profile, markets, platforms, watchlist, settings].find((result) => result.error);
  if (firstError?.error) throw new Error(firstError.error.message);

  const { platforms: platformRows, assets } = store.get();
  return {
    experience: (profile.data?.experience_level as ExperienceId | null) ?? null,
    markets: (markets.data ?? []).map((row) => marketOfClass[row.asset_class as AssetRow['asset_class']]),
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
    },
    onboardingDone: Boolean(profile.data?.onboarding_completed_at),
  };
}

export async function saveExperience(userId: string, id: ExperienceId) {
  await supabase.from('profiles').update({ experience_level: id }).eq('id', userId);
}

export function saveMarkets(userId: string, markets: MarketId[]) {
  return enqueue(() => writeMarkets(userId, markets));
}

async function writeMarkets(userId: string, markets: MarketId[]) {
  await supabase.from('user_markets').delete().eq('user_id', userId);
  if (markets.length === 0) return;
  await supabase
    .from('user_markets')
    .insert(markets.map((market) => ({ user_id: userId, asset_class: classOfMarket[market] })));
}

export function savePlatforms(userId: string, slugs: string[]) {
  return enqueue(() => writePlatforms(userId, slugs));
}

async function writePlatforms(userId: string, slugs: string[]) {
  await supabase.from('user_platforms').delete().eq('user_id', userId);
  const rows = slugs.map(platformIdOf).filter((id): id is string => Boolean(id));
  if (rows.length === 0) return;
  await supabase.from('user_platforms').insert(rows.map((platform_id) => ({ user_id: userId, platform_id })));
}

export function setWatching(userId: string, symbol: string, watching: boolean) {
  return enqueue(() => writeWatching(userId, symbol, watching));
}

async function writeWatching(userId: string, symbol: string, watching: boolean) {
  const assetId = assetIdOf(symbol);
  if (!assetId) return;
  if (watching) {
    await supabase.from('watchlist_items').upsert({ user_id: userId, asset_id: assetId }, { onConflict: 'user_id,asset_id' });
  } else {
    await supabase.from('watchlist_items').delete().eq('user_id', userId).eq('asset_id', assetId);
  }
}

export async function saveNotifications(userId: string, prefs: NotificationPrefsRow) {
  await supabase
    .from('notification_settings')
    .upsert({ user_id: userId, new_signals: prefs.signals, signal_updates: prefs.updates, market_alerts: prefs.alerts });
}

export async function completeOnboarding(userId: string) {
  await supabase.from('profiles').update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: 4 }).eq('id', userId);
}
