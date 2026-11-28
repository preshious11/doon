import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
  type RefreshControlProps,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_CLEARANCE } from '@/components/floating-tab-bar';
import { GlowBackground, type GlowVariant } from '@/components/glow-background';
import { useHideOnScroll } from '@/hooks/hide-on-scroll';
import { useLayout } from '@/hooks/use-layout';
import { layout, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type ScreenProps = {
  children?: ReactNode;
  header?: ReactNode;
  glow?: GlowVariant;
  footer?: ReactNode;
  scroll?: boolean;
  topOffset?: number;
  tabBarClearance?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
};

export function Screen({
  children,
  header,
  glow,
  footer,
  scroll = false,
  topOffset = spacing.xxxl,
  refreshControl,
  tabBarClearance = false,
}: ScreenProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { padding } = useLayout();
  const sidePadding = padding;
  const hide = useHideOnScroll();
  const ScrollComponent = tabBarClearance ? Animated.ScrollView : ScrollView;

  const column = { width: '100%', maxWidth: layout.contentMaxWidth + sidePadding * 2, alignSelf: 'center' } as const;

  const body = scroll ? (
    <ScrollComponent
      style={styles.flex}
      onScroll={tabBarClearance ? hide.onScroll : undefined}
      onContentSizeChange={tabBarClearance ? hide.onContentSizeChange : undefined}
      onLayout={tabBarClearance ? hide.onLayout : undefined}
      scrollEventThrottle={16}
      refreshControl={refreshControl}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        column,
        { paddingTop: header ? 0 : insets.top + topOffset, paddingHorizontal: sidePadding, paddingBottom: insets.bottom + (tabBarClearance ? TAB_BAR_CLEARANCE : 0) + spacing.xxl },
      ]}>
      {children}
    </ScrollComponent>
  ) : (
    <View style={[styles.flex, column, { paddingTop: header ? 0 : insets.top + topOffset, paddingHorizontal: sidePadding }]}>
      {children}
    </View>
  );

  return (
    <View style={styles.root}>
      {glow ? <GlowBackground variant={glow} /> : null}
      {header ? (
        <View style={styles.header}>
          <View style={[column, { paddingTop: insets.top + topOffset, paddingHorizontal: sidePadding, paddingBottom: spacing.sm }]}>
            {header}
          </View>
        </View>
      ) : null}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {body}
        {scroll && !glow && !header ? <View pointerEvents="none" style={[styles.statusScrim, { height: insets.top }]} /> : null}
        {footer ? (
          <View
            style={[
              column,
              styles.footer,
              { paddingHorizontal: sidePadding, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm },
            ]}>
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexShrink: 0, zIndex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  statusScrim: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.background },
  footer: { gap: spacing.md },
}));
