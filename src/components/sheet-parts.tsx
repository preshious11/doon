import type { ImageSource } from 'expo-image';
import { Children, Fragment, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, sheetRadius, spacing, touchTarget } from '@/theme';
import { createStyles, useColors, useScheme } from '@/theme/theme-context';

const SHEET_MAX_HEIGHT_RATIO = 0.78;

type SheetFrameProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function SheetFrame({ title, subtitle, children, footer }: SheetFrameProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottomInset = Math.max(insets.bottom, spacing.lg);

  return (
    <View style={[styles.container, { maxHeight: height * SHEET_MAX_HEIGHT_RATIO }]}>
      {Platform.OS === 'android' ? <View style={styles.grabber} /> : null}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.frame,
          { paddingBottom: footer ? spacing.lg : bottomInset + spacing.sm },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        bounces={false}>
        <View style={styles.titleBlock}>
          <AppText variant="title3Semibold" accessibilityRole="header">
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="footnote" color="sheetSubtitle">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: bottomInset + spacing.xs }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function SheetGroup({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const items = Children.toArray(children);
  return (
    <View style={styles.group}>
      {items.map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={styles.divider} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

type SheetOptionProps = {
  label: string;
  icon?: ImageSource | number;
  leading?: ReactNode;
  selected: boolean;
  selector: 'check' | 'checkbox';
  onPress: () => void;
};

export function SheetOption({ label, icon, leading, selected, selector, onPress }: SheetOptionProps) {
  const styles = useStyles();
  const scheme = useScheme();
  return (
    <PressableFeedback
      haptic="selection"
      accessibilityRole={selector === 'check' ? 'radio' : 'checkbox'}
      accessibilityLabel={label}
      accessibilityState={selector === 'check' ? { selected } : { checked: selected }}
      onPress={onPress}
      style={styles.row}>
      <View style={styles.label}>
        {leading ?? (icon ? <Icon source={icon} size={iconSize.lg} color="textSecondary" /> : null)}
        <AppText variant={selected && selector === 'check' ? 'bodyBold' : 'bodyMedium'} numberOfLines={1} style={styles.text}>
          {label}
        </AppText>
      </View>
      {selector === 'check' ? (
        selected ? (
          <Icon source={require('@/assets/icons/radio-checked.svg')} size={iconSize.md} color="textPrimary" />
        ) : null
      ) : (
        <Icon
          source={
            selected
              ? scheme === 'light'
                ? require('@/assets/icons/checkbox-checked-light.svg')
                : require('@/assets/icons/checkbox-checked.svg')
              : require('@/assets/icons/checkbox-empty.svg')
          }
          size={iconSize.lg}
          color={selected ? undefined : 'textSecondary'}
        />
      )}
    </PressableFeedback>
  );
}

type SheetSwitchRowProps = {
  label: string;
  caption: string;
  icon: ImageSource | number;
  value: boolean;
  onChange: (value: boolean) => void;
};

export function SheetSwitchRow({ label, caption, icon, value, onChange }: SheetSwitchRowProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.label}>
        <Icon source={icon} size={iconSize.lg} color="textSecondary" />
        <View style={styles.switchText}>
          <AppText variant="bodyMedium">{label}</AppText>
          <AppText variant="caption" color="sheetSubtitle">
            {caption}
          </AppText>
        </View>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.switchTrackOff, true: colors.positive }}
        thumbColor={colors.switchThumb}
        ios_backgroundColor={colors.switchTrackOff}
      />
    </View>
  );
}

type SheetButtonProps = {
  label: string;
  onPress: () => void;
  icon?: ImageSource | number;
  tone: 'primary' | 'destructive' | 'neutral';
};

export function SheetButton({ label, onPress, icon, tone }: SheetButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const onDark = tone === 'neutral';
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      rippleColor={onDark ? colors.rippleLight : colors.rippleDark}
      style={[styles.button, tone === 'primary' ? styles.primary : tone === 'destructive' ? styles.destructive : styles.neutral]}>
      {icon ? (
        <Icon
          source={icon}
          size={iconSize.md}
          color={tone === 'primary' ? 'onBrandPrimary' : tone === 'destructive' ? 'onDestructive' : 'textPrimary'}
        />
      ) : null}
      <AppText variant="bodyBold" color={tone === 'neutral' ? 'textPrimary' : tone === 'destructive' ? 'onDestructive' : 'onBrandPrimary'}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  container: {
    backgroundColor: colors.sheetSurface,
    borderTopLeftRadius: sheetRadius,
    borderTopRightRadius: sheetRadius,
    overflow: 'hidden',
  },
  grabber: {
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.sheetDivider,
    alignSelf: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  scroll: { flexGrow: 0 },
  frame: {
    paddingHorizontal: spacing.lg,
    paddingTop: Platform.OS === 'android' ? spacing.sm : spacing.lg,
    gap: spacing.lg,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.sheetSurface,
  },
  titleBlock: { gap: spacing.xs },
  group: { backgroundColor: colors.sheetGroup, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.sheetDivider },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: touchTarget + spacing.xs,
    paddingVertical: spacing.sm,
  },
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  text: { flexShrink: 1 },
  switchText: { gap: spacing.xs, flexShrink: 1 },
  button: {
    minHeight: touchTarget + spacing.sm,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  primary: { backgroundColor: colors.brandPrimary },
  destructive: { backgroundColor: colors.destructive },
  neutral: { backgroundColor: colors.sheetGroup },
}));
