import { SortOptionsSheet, type SortOption } from '@/components/sort-options-sheet';
import { useStatsAsset, type StatsAsset } from '@/data/sort-store';

const options: readonly SortOption<StatsAsset>[] = [
  { id: 'all', label: 'All assets', icon: require('@/assets/icons/menu-all-assets.svg') },
  { id: 'crypto', label: 'Crypto', icon: require('@/assets/icons/menu-crypto.svg') },
  { id: 'forex', label: 'Forex', icon: require('@/assets/icons/menu-forex.svg') },
  { id: 'stocks', label: 'Stocks', icon: require('@/assets/icons/menu-stocks.svg') },
  { id: 'commodities', label: 'Commodities', icon: require('@/assets/icons/menu-commodities.svg') },
];

export default function StatsAssetsSheet() {
  const [asset, setAsset] = useStatsAsset();
  return (
    <SortOptionsSheet
      title="Assets"
      subtitle="Show results for one market."
      options={options}
      selected={asset}
      onSelect={setAsset}
    />
  );
}
