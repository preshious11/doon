import { router } from 'expo-router';

import { SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import type { ExperienceId } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { useCopy } from '@/lib/copy';

const options: readonly { id: ExperienceId; label: string; icon: number }[] = [
  { id: 'starting', label: 'Just getting started', icon: require('@/assets/icons/sprout.svg') },
  { id: 'consistent', label: 'Building consistency', icon: require('@/assets/icons/trend-up.svg') },
  { id: 'experienced', label: 'Experienced trader', icon: require('@/assets/icons/target.svg') },
  { id: 'expert', label: 'Full-time / expert trader', icon: require('@/assets/icons/star-outline.svg') },
];

export default function TradingLevelSheet() {
  const t = useCopy();
  const { experience, setExperience } = useSetup();
  return (
    <SheetFrame title="Trading level" subtitle={t('level.sheet.subtitle')}>
      <SheetGroup>
        {options.map((option) => (
          <SheetOption
            key={option.id}
            label={option.label}
            icon={option.icon}
            selected={experience === option.id}
            selector="check"
            onPress={async () => {
              if ((await setExperience(option.id)).status !== 'success') return;
              router.back();
            }}
          />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
