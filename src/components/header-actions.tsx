import type { ImageSource } from 'expo-image';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { badgeSize, minTouchTarget, radius, spacing, iconSize } from '@/theme';
import { useColors } from '@/theme/theme-context';

const target = Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android });

export function HeaderActions({ children }: { children: ReactNode }) {
  return <GlassSurface style={styles.pill}>{children}</GlassSurface>;
}

type HeaderButtonProps = {
  accessibilityLabel: string;
  onPress?: () => void;
  icon?: ImageSource | number;
  label?: string;
  /** A small dot on the icon: something new. */
  badge?: boolean;
};

export function HeaderButton({ accessibilityLabel, onPress, icon, label, badge = false }: HeaderButtonProps) {
  const colors = useColors();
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
        <View>
          <Icon source={icon} size={iconSize.md} color="textPrimary" />
          {badge ? <View style={[styles.badge, { backgroundColor: colors.negative, borderColor: colors.surface }]} /> : null}
        </View>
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
  badge: { position: 'absolute', top: -spacing.xs / 2, right: -spacing.xs / 2, width: badgeSize.dot + 2, height: badgeSize.dot + 2, borderRadius: radius.pill, borderWidth: 1 },
});
