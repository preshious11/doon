import type { ImageSource } from 'expo-image';
import { router, useNavigation } from 'expo-router';
import { Children, Fragment, useEffect, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Platform, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { disabledOpacity, iconSize, radius, sheetRadius, spacing, touchTarget } from '@/theme';
import { createStyles, useColors, useScheme } from '@/theme/theme-context';
import { haptics } from '@/utils/haptics';
import { hitSlopFor } from '@/utils/hit-slop';

const SHEET_MAX_HEIGHT_RATIO = 0.85;

type SheetFrameProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  fill?: boolean;
  onClose?: () => void;
  // While a request is running the sheet cannot be closed: no close button, swipe-down or Back.
  locked?: boolean;
};

// Blocks swipe-to-dismiss and the Android Back button while `locked`. Navigation the app starts itself still works.
function useDismissLock(locked: boolean) {
  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !locked });
    if (!locked) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [locked, navigation]);
}

export function SheetFrame({ title, subtitle, children, footer, fill = false, onClose, locked = false }: SheetFrameProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottomInset = Math.max(insets.bottom, spacing.lg);
  const handleClose = onClose ?? (() => router.back());
  useDismissLock(locked);

  return (
    <View style={[styles.container, fill ? styles.containerFill : { maxHeight: height * SHEET_MAX_HEIGHT_RATIO }]}>
      {Platform.OS === 'android' ? <View style={styles.grabber} /> : null}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <AppText variant="title3Semibold" accessibilityRole="header" style={styles.titleText}>
            {title}
          </AppText>
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            hitSlop={hitSlopFor(iconSize.lg)}
            onPress={handleClose}
            style={[styles.closeButton, locked && styles.inactive]}>
            <Icon source={require('@/assets/icons/cancel-x.svg')} size={iconSize.md} color="textSecondary" />
          </PressableFeedback>
        </View>
        {subtitle ? (
          <AppText variant="footnote" color="sheetSubtitle" balanced>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <ScrollView
        style={fill ? styles.scrollFill : styles.scroll}
        contentContainerStyle={[
          styles.frame,
          { paddingBottom: footer ? spacing.lg : bottomInset + spacing.xs },
        ]}
        nestedScrollEnabled
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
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
        accessibilityHint={caption}
        value={value}
        onValueChange={(next) => {
          haptics.selection();
          onChange(next);
        }}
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
  // `busy` shows a spinner in place of the icon; busy or disabled buttons ignore taps.
  busy?: boolean;
  disabled?: boolean;
};

export function SheetButton({ label, onPress, icon, tone, busy = false, disabled = false }: SheetButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const onDark = tone === 'neutral';
  const inactive = busy || disabled;
  const foreground = tone === 'primary' ? 'onBrandPrimary' : tone === 'destructive' ? 'onDestructive' : 'textPrimary';
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      rippleColor={onDark ? colors.rippleLight : colors.rippleDark}
      style={[
        styles.button,
        tone === 'primary' ? styles.primary : tone === 'destructive' ? styles.destructive : styles.neutral,
        disabled && !busy && styles.inactive,
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={colors[foreground]} style={styles.spinner} />
      ) : icon ? (
        <Icon source={icon} size={iconSize.md} color={foreground} />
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
  containerFill: {
    flex: 1,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.sheetDivider,
    alignSelf: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  header: {
    paddingHorizontal: spacing.xxl,
    paddingTop: Platform.OS === 'android' ? spacing.sm : spacing.xxl,
    paddingBottom: spacing.md,
    gap: spacing.xs,
  },
  scroll: { flexGrow: 0 },
  scrollFill: { flex: 1 },
  frame: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.xs,
    gap: spacing.lg,
  },
  footer: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.sm,
    backgroundColor: colors.sheetSurface,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  titleText: { flex: 1 },
  closeButton: {
    width: iconSize.lg + spacing.sm,
    height: iconSize.lg + spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.sheetGroup,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, flexShrink: 1 },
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
  inactive: { opacity: disabledOpacity },
  spinner: { width: iconSize.md, height: iconSize.md },
}));
