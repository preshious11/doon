import { Image } from 'expo-image';

import { logoSize } from '@/theme';
import { useScheme } from '@/theme/theme-context';

const mark = require('@/assets/brand/logo-mark.svg');
const markLight = require('@/assets/brand/logo-mark-light.svg');

export function Logo({ size = logoSize.sm }: { size?: number }) {
  const scheme = useScheme();
  return (
    <Image
      source={scheme === 'light' ? markLight : mark}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityLabel="Doon logo"
    />
  );
}
