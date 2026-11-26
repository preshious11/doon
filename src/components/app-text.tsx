import { Text, type TextProps } from 'react-native';

import { useScale } from '@/hooks/use-scale';
import { maxFontScale, scaleRange, typography, type ColorRole, type TypographyRole } from '@/theme';
import { useColors } from '@/theme/theme-context';

export type AppTextProps = TextProps & {
  variant?: TypographyRole;
  color?: ColorRole;
  tabular?: boolean;
};

export function AppText({
  variant = 'body',
  color = 'textPrimary',
  tabular = false,
  style,
  maxFontSizeMultiplier = maxFontScale,
  ...rest
}: AppTextProps) {
  const colors = useColors();
  const scale = useScale();
  const base = typography[variant];
  const fontSize = Math.max(scaleRange.minFontSize, Math.round(base.fontSize * scale));
  const lineHeight = Math.round(base.lineHeight * (fontSize / base.fontSize));
  return (
    <Text
      style={[base, { fontSize, lineHeight, color: colors[color] }, tabular && { fontVariant: ['tabular-nums'] }, style]}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
    />
  );
}
