import type { Insets } from 'react-native';

import { touchTarget } from '@/theme';

export function hitSlopFor(visualHeight: number, visualWidth: number = touchTarget): Insets {
  const vertical = Math.max(0, Math.ceil((touchTarget - visualHeight) / 2));
  const horizontal = Math.max(0, Math.ceil((touchTarget - visualWidth) / 2));
  return { top: vertical, bottom: vertical, left: horizontal, right: horizontal };
}
