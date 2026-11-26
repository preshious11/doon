import { useWindowDimensions } from 'react-native';

import { scaleRange } from '@/theme';

export function useScale() {
  const { width } = useWindowDimensions();
  return Math.min(1, Math.max(scaleRange.min, width / scaleRange.referenceWidth));
}
