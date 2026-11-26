import type { SignalDetailTone } from '@/data/signal-detail-types';
import type { ColorRole } from '@/theme';

export const toneColor: Record<SignalDetailTone, ColorRole> = {
  neutral: 'textPrimary',
  positive: 'positive',
  negative: 'negative',
  muted: 'textSecondary',
};
