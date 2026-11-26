import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { createStyles, useScheme } from '@/theme/theme-context';

const hasLiquidGlass = isLiquidGlassAvailable();

type GlassSurfaceProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
};

export function GlassSurface({ children, style, blurTarget }: GlassSurfaceProps) {
  const styles = useStyles();
  const scheme = useScheme();
  if (hasLiquidGlass) {
    return (
      <GlassView glassEffectStyle="regular" style={style}>
        {children}
      </GlassView>
    );
  }

  if (Platform.OS === 'ios') {
    return (
      <BlurView intensity={60} tint={scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'} style={[styles.edge, style]}>
        <View style={styles.wash} pointerEvents="none" />
        {children}
      </BlurView>
    );
  }

  if (blurTarget) {
    return (
      <BlurView
        blurTarget={blurTarget}
        blurMethod="dimezisBlurView"
        intensity={40}
        tint={scheme}
        style={[styles.edge, style]}>
        <View style={styles.wash} pointerEvents="none" />
        {children}
      </BlurView>
    );
  }

  return (
    <View style={[styles.edge, styles.fallback, style]}>
      <View style={styles.wash} pointerEvents="none" />
      {children}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  edge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassEdge,
    overflow: 'hidden',
  },
  fallback: { backgroundColor: colors.glassFill },
  wash: { ...StyleSheet.absoluteFill, backgroundColor: colors.glassWash },
}));
