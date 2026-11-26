import { SortOptionsSheet, type SortOption } from '@/components/sort-options-sheet';
import { useSignalsSort, type SignalsSort } from '@/data/sort-store';

const options: readonly SortOption<SignalsSort>[] = [
  { id: 'newest', label: 'Newest first', icon: require('@/assets/icons/sort-newest-first.svg') },
  { id: 'oldest', label: 'Oldest first', icon: require('@/assets/icons/sort-oldest-first.svg') },
  { id: 'closest', label: 'Closest to take profit', icon: require('@/assets/icons/sort-closest-target.svg') },
  { id: 'biggest', label: 'Biggest move', icon: require('@/assets/icons/sort-biggest-move.svg') },
];

export default function SignalsSortSheet() {
  const [sort, setSort] = useSignalsSort();
  return (
    <SortOptionsSheet
      title="Sort signals"
      subtitle="Choose how active signals are ordered."
      options={options}
      selected={sort}
      onSelect={setSort}
    />
  );
}
