import { useWindowDimensions } from 'react-native';

import { useLayout } from '@/hooks/use-layout';
import { layout, maxDenseFontScale, spacing, typography } from '@/theme';

// Average glyph width as a share of the font size, for the bold figures in the level grid.
const FIGURE_WIDTH = 0.62;

// Picks how many level columns fit. A column needs room for the longest value at the user's font size,
// so live prices with more digits wrap to a second row instead of squeezing together.
export function useLevelColumns(count: number, longestValue: number = 0, cardInset: number = spacing.lg) {
  const { columnWidth, padding } = useLayout();
  const { fontScale } = useWindowDimensions();
  const inner = columnWidth - padding * 2 - cardInset * 2;
  const figure = typography.footnoteBold.fontSize * FIGURE_WIDTH * Math.min(fontScale, maxDenseFontScale);
  const needed = Math.max(layout.minLevelColumn, longestValue * figure);

  const fits = (columns: number) => (inner - spacing.md * (columns - 1)) / columns >= needed;
  const columns = [count, 3, 2].find((candidate) => candidate <= count && fits(candidate)) ?? Math.min(2, count);
  return { columns };
}
