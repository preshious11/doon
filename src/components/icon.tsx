import { Image, type ImageSource } from 'expo-image';
import { useScale } from '@/hooks/use-scale';
import type { ColorRole } from '@/theme';
import { iconSize } from '@/theme';
import { useColors } from '@/theme/theme-context';

type IconProps = {
  source: ImageSource | number;
  size?: number;
  color?: ColorRole;
};

export function Icon({ source, size = iconSize.md, color }: IconProps) {
  const colors = useColors();
  const scaled = Math.round(size * useScale());
  return (
    <Image
      source={source}
      style={{ width: scaled, height: scaled }}
      contentFit="contain"
      tintColor={color ? colors[color] : undefined}
      accessible={false}
    />
  );
}
