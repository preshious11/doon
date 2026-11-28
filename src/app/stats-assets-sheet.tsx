import { SortOptionsSheet, type SortOption } from '@/components/sort-options-sheet';
import { useStatsAsset, type StatsAsset } from '@/data/sort-store';
import { useCopy } from '@/lib/copy';

const options: readonly SortOption<StatsAsset>[] = [
  { id: 'all', label: 'All assets', icon: require('@/assets/icons/menu-all-assets.svg') },
  { id: 'crypto', label: 'Crypto', icon: require('@/assets/icons/menu-crypto.svg') },
  { id: 'forex', label: 'Forex', icon: require('@/assets/icons/menu-forex.svg') },
  { id: 'stocks', label: 'Stocks', icon: require('@/assets/icons/menu-stocks.svg') },
  { id: 'commodities', label: 'Commodities', icon: require('@/assets/icons/menu-commodities.svg') },
];

export default function StatsAssetsSheet() {
  const t = useCopy();
  const [asset, setAsset] = useStatsAsset();
  return (
    <SortOptionsSheet
      title="Assets"
      subtitle={t('stats.assets.subtitle')}
      options={options}
      selected={asset}
      onSelect={setAsset}
    />
  );
}
