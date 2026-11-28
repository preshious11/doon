import { router } from 'expo-router';

import { SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import { useSetup, type ThemePreference } from '@/state/setup-context';
import { useCopy } from '@/lib/copy';

const options: readonly { id: ThemePreference; label: string; icon: number }[] = [
  { id: 'light', label: 'Light', icon: require('@/assets/icons/sun.svg') },
  { id: 'dark', label: 'Dark', icon: require('@/assets/icons/moon.svg') },
  { id: 'system', label: 'System default', icon: require('@/assets/icons/phone.svg') },
];

export default function ThemeSheet() {
  const t = useCopy();
  const { theme, setTheme } = useSetup();
  return (
    <SheetFrame title="Theme" subtitle={t('theme.sheet.subtitle')}>
      <SheetGroup>
        {options.map((option) => (
          <SheetOption
            key={option.id}
            label={option.label}
            icon={option.icon}
            selected={theme === option.id}
            selector="check"
            onPress={() => {
              setTheme(option.id);
              router.back();
            }}
          />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
