import { useEffect, useRef } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';

import { Pill } from '@/components/pill';
import { useLayout } from '@/hooks/use-layout';
import { spacing } from '@/theme';

type FilterPillsProps<T extends string> = {
  options: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
  inset?: boolean;
};

export function FilterPills<T extends string>({ options, selected, onSelect, inset = true }: FilterPillsProps<T>) {
  const { padding } = useLayout();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const frames = useRef<Record<string, { x: number; width: number }>>({});
  const viewport = useRef(0);
  const offset = useRef(0);

  useEffect(() => {
    const frame = frames.current[selected];
    if (!frame || viewport.current === 0) return;
    const margin = padding;
    const left = frame.x - margin;
    const right = frame.x + frame.width + margin - viewport.current;
    if (left < offset.current) scrollRef.current?.scrollTo({ x: Math.max(0, left), animated: true });
    else if (right > offset.current) scrollRef.current?.scrollTo({ x: right, animated: true });
  }, [selected, padding]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(event) => {
        viewport.current = event.nativeEvent.layout.width;
      }}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.x;
      }}
      scrollEventThrottle={16}
      style={[styles.bleed, inset ? { marginHorizontal: -padding } : null]}
      contentContainerStyle={[styles.row, inset ? { paddingHorizontal: padding } : null]}>
      {options.map((option) => (
        <View
          key={option.id}
          onLayout={(event) => {
            frames.current[option.id] = { x: event.nativeEvent.layout.x, width: event.nativeEvent.layout.width };
          }}>
          <Pill label={option.label} selected={option.id === selected} onPress={() => onSelect(option.id)} />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bleed: { flexGrow: 0 },
  row: { gap: spacing.sm, alignItems: 'center' },
});
