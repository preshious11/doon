import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { darkColors, lightColors, type Palette } from '@/theme/palettes';
import { useSetup } from '@/state/setup-context';

export type Scheme = 'light' | 'dark';

type ThemeValue = { scheme: Scheme; colors: Palette };

const ThemeContext = createContext<ThemeValue>({ scheme: 'dark', colors: darkColors });

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const { theme } = useSetup();
  const system = useColorScheme();
  const scheme: Scheme = theme === 'system' ? (system === 'light' ? 'light' : 'dark') : theme;
  const value = useMemo(() => ({ scheme, colors: scheme === 'light' ? lightColors : darkColors }), [scheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useColors(): Palette {
  return useContext(ThemeContext).colors;
}

export function useScheme(): Scheme {
  return useContext(ThemeContext).scheme;
}

type StyleMap = Record<string, ViewStyle | TextStyle | ImageStyle>;

export function createStyles<T extends StyleMap>(factory: (colors: Palette) => T) {
  const cache = new Map<Palette, T>();
  return function useStyles(): T {
    const colors = useColors();
    let styles = cache.get(colors);
    if (!styles) {
      styles = StyleSheet.create(factory(colors));
      cache.set(colors, styles);
    }
    return styles;
  };
}
