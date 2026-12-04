import { router, usePathname } from 'expo-router';
import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { resetTabBar, setTabBarTravel, useTabBarOffset } from '@/hooks/hide-on-scroll';
import { useLayout } from '@/hooks/use-layout';
import { iconSize, layout, maxDenseFontScale, radius, spacing, tabBar } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export const TAB_BAR_CLEARANCE = tabBar.height + tabBar.bottomGap;

const tabs = [
  { name: 'home', href: '/home', label: 'Home', icon: require('@/assets/icons/home-01.svg') },
  { name: 'signals', href: '/signals', label: 'Signals', icon: require('@/assets/icons/pulse-01.svg') },
  { name: 'watchlist', href: '/watchlist', label: 'Watchlist', icon: require('@/assets/icons/star.svg') },
  { name: 'explore', href: '/explore', label: 'Explore', icon: require('@/assets/icons/book-open-02.svg') },
] as const;

type FloatingTabBarProps = {
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
};

export function FloatingTabBar({ blurTarget }: FloatingTabBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { padding } = useLayout();
  const searchFocused = pathname === '/search';
  const offset = useTabBarOffset();
  const { translateY, max } = offset;
  const [hidden, setHidden] = useState(false);
  const travel = tabBar.height + tabBar.bottomGap + insets.bottom;

  useEffect(() => {
    setTabBarTravel(offset, travel);
  }, [offset, travel]);

  // Switching tabs always brings the bar back.
  useEffect(() => {
    resetTabBar(offset);
  }, [offset, pathname]);

  // Only the moment the bar becomes hidden or shown reaches React, never every scroll frame.
  useAnimatedReaction(
    () => max.value > 0 && translateY.value >= max.value * 0.9,
    (isHidden, previous) => {
      if (isHidden !== previous) scheduleOnRN(setHidden, isHidden);
    },
  );

  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  if (searchFocused) return null;

  return (
    <Animated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[styles.anchor, { bottom: insets.bottom + tabBar.bottomGap }, slideStyle]}>
      <View
        pointerEvents="box-none"
        style={[styles.row, { maxWidth: layout.contentMaxWidth + padding * 2, paddingHorizontal: padding }]}>
        <GlassSurface blurTarget={blurTarget} style={styles.pill}>
          {tabs.map((tab) => {
            const focused = pathname === tab.href;
            return (
              <PressableFeedback
                key={tab.name}
                haptic="selection"
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: focused }}
                onPress={() => router.navigate(tab.href)}
                style={[styles.tab, focused && styles.tabSelected]}>
                <Icon source={tab.icon} size={iconSize.lg} color="textPrimary" />
                <AppText
                  variant="captionMedium"
                  color="textPrimary"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  maxFontSizeMultiplier={maxDenseFontScale}>
                  {tab.label}
                </AppText>
              </PressableFeedback>
            );
          })}
        </GlassSurface>
        <GlassSurface blurTarget={blurTarget} style={styles.search}>
          <PressableFeedback
            haptic="selection"
            accessibilityRole="tab"
            accessibilityLabel="Search"
            accessibilityState={{ selected: searchFocused }}
            onPress={() => router.navigate('/search')}
            style={styles.searchButton}>
            <Icon source={require('@/assets/icons/search-01.svg')} size={iconSize.lg} color="textPrimary" />
          </PressableFeedback>
        </GlassSurface>
      </View>
    </Animated.View>
  );
}

const useStyles = createStyles((colors) => ({
  anchor: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  row: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: tabBar.gap },
  pill: {
    flex: 1,
    height: tabBar.height,
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.xs,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  tab: {
    flex: 1,
    height: tabBar.tabHeight,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.pill,
  },
  tabSelected: { backgroundColor: colors.glassSelected },
  search: {
    width: tabBar.searchSize,
    height: tabBar.searchSize,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  searchButton: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
}));
