import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { useLevelColumns } from '@/hooks/use-level-columns';
import type { ColorRole } from '@/theme';
import { iconSize, maxDenseFontScale, spacing } from '@/theme';

export type LevelGridItem = {
  label: string;
  value: string;
  color: ColorRole;
  /** A target that has been hit: shown green with a tick. */
  hit?: boolean;
};

type LevelGridProps = {
  items: readonly LevelGridItem[];
  labelColor: ColorRole;
};

export function LevelGrid({ items, labelColor }: LevelGridProps) {
  const longest = Math.max(0, ...items.map((item) => item.value.length));
  const { columns } = useLevelColumns(items.length, longest);
  const rows: LevelGridItem[][] = [];
  for (let start = 0; start < items.length; start += columns) {
    rows.push(items.slice(start, start + columns));
  }

  return (
    <View style={styles.rows}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((item) => (
            <View key={item.label} accessible accessibilityLabel={`${item.label} ${item.value}${item.hit ? ', hit' : ''}`} style={styles.cell}>
              <View style={styles.labelRow}>
                <AppText variant="caption" color={item.hit ? 'positive' : labelColor} numberOfLines={1} maxFontSizeMultiplier={maxDenseFontScale}>
                  {item.label}
                </AppText>
                {item.hit ? <Icon source={require('@/assets/icons/circle-check.svg')} size={iconSize.xs} color="positive" /> : null}
              </View>
              <AppText
                variant="footnoteBold"
                color={item.color}
                tabular
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={maxDenseFontScale}>
                {item.value}
              </AppText>
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, index) => (
            <View key={`filler-${index}`} style={styles.cell} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  cell: { flex: 1, gap: spacing.xs },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
