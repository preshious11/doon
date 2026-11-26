import type { ImageSource } from 'expo-image';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, radius, spacing, iconSize } from '@/theme';

const target = Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android });

export function HeaderActions({ children }: { children: ReactNode }) {
  return <GlassSurface style={styles.pill}>{children}</GlassSurface>;
}

type HeaderButtonProps = {
  accessibilityLabel: string;
  onPress?: () => void;
  icon?: ImageSource | number;
  label?: string;
};

export function HeaderButton({ accessibilityLabel, onPress, icon, label }: HeaderButtonProps) {
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[styles.button, label ? styles.labelButton : null]}>
      {label ? (
        <AppText variant="calloutSemibold" color="textPrimary" numberOfLines={1}>
          {label}
        </AppText>
      ) : icon ? (
        <Icon source={icon} size={iconSize.md} color="textPrimary" />
      ) : null}
    </PressableFeedback>
  );
}

export function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <View style={styles.row}>
      <AppText variant="title" accessibilityRole="header" style={styles.title}>
        {title}
      </AppText>
      {actions}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flexShrink: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xs,
    overflow: 'hidden',
  },
  button: { width: target, height: target, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  labelButton: { width: undefined, paddingHorizontal: spacing.md },
});
