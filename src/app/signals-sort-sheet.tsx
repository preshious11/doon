import { SortOptionsSheet, type SortOption } from '@/components/sort-options-sheet';
import { useSignalsSort, type SignalsSort } from '@/data/sort-store';
import { useCopy } from '@/lib/copy';

const options: readonly SortOption<SignalsSort>[] = [
  { id: 'newest', label: 'Newest first', icon: require('@/assets/icons/sort-newest-first.svg') },
  { id: 'oldest', label: 'Oldest first', icon: require('@/assets/icons/sort-oldest-first.svg') },
  { id: 'closest', label: 'Closest to take profit', icon: require('@/assets/icons/sort-closest-target.svg') },
  { id: 'biggest', label: 'Biggest move', icon: require('@/assets/icons/sort-biggest-move.svg') },
];

export default function SignalsSortSheet() {
  const t = useCopy();
  const [sort, setSort] = useSignalsSort();
  return (
    <SortOptionsSheet
      title="Sort signals"
      subtitle={t('sort.signals.subtitle')}
      options={options}
      selected={sort}
      onSelect={setSort}
    />
  );
}
