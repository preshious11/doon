import { createElement } from 'react';
import { Text, type TextProps } from 'react-native';

import { useScale } from '@/hooks/use-scale';
import { maxFontScale, readingWidth, scaleRange, typography, type ColorRole, type TypographyRole } from '@/theme';
// @ts-ignore TS6142: theme-context is TSX, and this file may be compiled without JSX enabled.
import { useColors } from '@/theme/theme-context';

export type AppTextProps = TextProps & {
  variant?: TypographyRole;
  color?: ColorRole;
  tabular?: boolean;
  /** Short centred or sheet text: balanced lines, and no single word left alone on the last line. */
  balanced?: boolean;
};

// A non-breaking space between the last two words keeps the last line from being a single word.
export function keepLastWordsTogether(text: string): string {
  if (text.length >= 120) return text;
  const at = text.lastIndexOf(' ');
  return at > 0 ? `${text.slice(0, at)}${String.fromCharCode(160)}${text.slice(at + 1)}` : text;
}

export function AppText({
  variant = 'body',
  color = 'textPrimary',
  tabular = false,
  balanced = false,
  style,
  children,
  maxFontSizeMultiplier = maxFontScale,
  ...rest
}: AppTextProps) {
  const colors = useColors();
  const scale = useScale();
  const base = typography[variant];
  const fontSize = Math.max(scaleRange.minFontSize, Math.round(base.fontSize * scale));
  const lineHeight = Math.round(base.lineHeight * (fontSize / base.fontSize));
  const long = variant === 'articleBody' ? { maxWidth: readingWidth.body } : null;
  return createElement(
    Text,
    {
      style: [base, { fontSize, lineHeight, color: colors[color] }, long, color === 'link' && { textDecorationLine: 'underline' }, tabular && { fontVariant: ['tabular-nums'] }, style],
      maxFontSizeMultiplier,
      textBreakStrategy: balanced ? 'balanced' : undefined,
      ...rest,
    },
    balanced && typeof children === 'string' ? keepLastWordsTogether(children) : children,
  );
}
