import { classOf } from '@/data/catalogue';
import { logoPlates } from '@/data/logo-plates';
import { logos } from '@/data/logos';
import { store } from '@/data/store';
import { copy } from '@/lib/copy';

export type ExperienceId = 'starting' | 'consistent' | 'experienced' | 'expert';
export type MarketId = 'forex' | 'crypto' | 'stocks' | 'indices' | 'commodities';
export type PlatformId = string;

export const experienceOptions: readonly { id: ExperienceId; label: string; icon: number }[] = [
  { id: 'starting', label: 'Just getting started', icon: require('@/assets/icons/exp-compass.svg') },
  { id: 'consistent', label: 'Building consistency', icon: require('@/assets/icons/exp-trend-up.svg') },
  { id: 'experienced', label: 'Experienced trader', icon: require('@/assets/icons/exp-candlestick.svg') },
  { id: 'expert', label: 'Full Time/Expert trader', icon: require('@/assets/icons/exp-zap.svg') },
];

export const marketOptions: readonly { id: MarketId; label: string; icon: number }[] = [
  { id: 'forex', label: 'Forex & Currencies', icon: require('@/assets/icons/market-globe.svg') },
  { id: 'crypto', label: 'Crypto', icon: require('@/assets/icons/market-bitcoin.svg') },
  { id: 'stocks', label: 'Stock and Equities', icon: require('@/assets/icons/market-briefcase.svg') },
  { id: 'indices', label: 'Indices', icon: require('@/assets/icons/market-chart-pie.svg') },
  { id: 'commodities', label: 'Commodities', icon: require('@/assets/icons/market-gem.svg') },
];

export function getPlatformOptions(): { id: PlatformId; label: string; logo: number; plate?: 'light' | 'dark' }[] {
  return store.get().platforms.map((platform) => ({
    id: platform.slug,
    label: platform.name,
    logo: logos[platform.logo_url ?? ''] ?? 0,
    plate: logoPlates[platform.logo_url ?? ''],
  }));
}

// The assets shown first when building a watchlist: the featured ones from the catalogue.
export function getPopularAssets(markets?: readonly MarketId[]): string[] {
  const classes = markets?.map((market) => classOf[market]);
  return store
    .get()
    .assets.filter((asset) => asset.featured_rank !== null && (classes === undefined || classes.includes(asset.asset_class)))
    .sort((a, b) => (a.featured_rank ?? 0) - (b.featured_rank ?? 0))
    .map((asset) => asset.symbol);
}

// A function, so the wording follows app_copy once it has loaded.
export const getOnboardingSlides = () => [
  {
    id: 'trust',
    title: copy('onboarding.slide1.title'),
    body: copy('onboarding.slide1.body'),
  },
  {
    id: 'feed',
    title: copy('onboarding.slide2.title'),
    body: copy('onboarding.slide2.body'),
  },
  {
    id: 'learn',
    title: copy('onboarding.slide3.title'),
    body: copy('onboarding.slide3.body'),
  },
];

export const marketShortLabels: Record<MarketId, string> = {
  forex: 'Forex',
  crypto: 'Crypto',
  stocks: 'Stocks',
  indices: 'Indices',
  commodities: 'Commodities',
};
