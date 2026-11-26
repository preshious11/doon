import { useWindowDimensions } from 'react-native';

import { layout } from '@/theme';

export function useLayout() {
  const { width, height } = useWindowDimensions();
  const isTablet = width >= layout.tabletBreakpoint;
  const padding = isTablet ? layout.screenPaddingTablet : layout.screenPadding;
  const columnWidth = Math.min(width, layout.contentMaxWidth + padding * 2);
  return { width, height, isTablet, padding, columnWidth, contentMaxWidth: layout.contentMaxWidth };
}
