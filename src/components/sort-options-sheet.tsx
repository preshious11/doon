import type { ImageSource } from 'expo-image';
import { router } from 'expo-router';

import { SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';

export type SortOption<T extends string> = {
  id: T;
  label: string;
  icon: ImageSource | number;
};

type SortOptionsSheetProps<T extends string> = {
  title: string;
  subtitle: string;
  options: readonly SortOption<T>[];
  selected: T;
  onSelect: (id: T) => void;
};

export function SortOptionsSheet<T extends string>({ title, subtitle, options, selected, onSelect }: SortOptionsSheetProps<T>) {
  return (
    <SheetFrame title={title} subtitle={subtitle}>
      <SheetGroup>
        {options.map((option) => (
          <SheetOption
            key={option.id}
            label={option.label}
            icon={option.icon}
            selected={option.id === selected}
            selector="check"
            onPress={() => {
              onSelect(option.id);
              router.back();
            }}
          />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
