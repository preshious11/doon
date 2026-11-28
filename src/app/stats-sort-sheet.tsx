import { SortOptionsSheet, type SortOption } from '@/components/sort-options-sheet';
import { useStatsSort, type StatsSort } from '@/data/sort-store';
import { useCopy } from '@/lib/copy';

const options: readonly SortOption<StatsSort>[] = [
  { id: 'newest', label: 'Newest first', icon: require('@/assets/icons/sort-newest-first.svg') },
  { id: 'oldest', label: 'Oldest first', icon: require('@/assets/icons/sort-oldest-first.svg') },
  { id: 'best', label: 'Best result', icon: require('@/assets/icons/sort-best-result.svg') },
  { id: 'worst', label: 'Worst result', icon: require('@/assets/icons/sort-worst-result.svg') },
];

export default function StatsSortSheet() {
  const t = useCopy();
  const [sort, setSort] = useStatsSort();
  return (
    <SortOptionsSheet
      title="Sort results"
      subtitle={t('sort.stats.subtitle')}
      options={options}
      selected={sort}
      onSelect={setSort}
    />
  );
}
