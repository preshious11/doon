import { router } from 'expo-router';
import { useState } from 'react';

import { SheetButton, SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import type { MarketId } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { useCopy } from '@/lib/copy';

const options: readonly { id: MarketId; label: string; icon: number }[] = [
  { id: 'forex', label: 'Forex & currencies', icon: require('@/assets/icons/arrows-swap.svg') },
  { id: 'crypto', label: 'Crypto', icon: require('@/assets/icons/bitcoin-circle.svg') },
  { id: 'stocks', label: 'Stocks & equities', icon: require('@/assets/icons/chart-bars.svg') },
  { id: 'indices', label: 'Indices', icon: require('@/assets/icons/line-chart.svg') },
  { id: 'commodities', label: 'Commodities', icon: require('@/assets/icons/gem.svg') },
];

export default function MarketsSheet() {
  const t = useCopy();
  const { markets, setMarkets, revision } = useSetup();
  const [draftRevision, setDraftRevision] = useState(revision);
  const [draft, setDraft] = useState<MarketId[]>(markets);

  const toggle = (id: MarketId) =>
    setDraft((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  return (
    <SheetFrame
      title="Markets"
      subtitle={t('markets.sheet.subtitle')}
      footer={
        <SheetButton
          label="Save"
          tone="primary"
          onPress={async () => {
            const result = await setMarkets(draft, draftRevision);
            if (result.status === 'conflict' && result.snapshot) {
              setDraft(result.snapshot.markets);
              setDraftRevision(result.snapshot.revision);
            }
            if (result.status !== 'success') return;
            router.back();
          }}
        />
      }>
      <SheetGroup>
        {options.map((option) => (
          <SheetOption
            key={option.id}
            label={option.label}
            icon={option.icon}
            selected={draft.includes(option.id)}
            selector="checkbox"
            onPress={() => toggle(option.id)}
          />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
