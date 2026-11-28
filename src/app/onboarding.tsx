import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, FlatList, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { GlowBackground } from '@/components/glow-background';
import { Logo } from '@/components/logo';
import { PageDots } from '@/components/page-dots';
import { PressableFeedback } from '@/components/pressable-feedback';
import { getOnboardingSlides } from '@/content/setup-options';
import { useCopy } from '@/lib/copy';
import { useScale } from '@/hooks/use-scale';
import { useLayout } from '@/hooks/use-layout';
import { useAuth } from '@/state/auth-context';
import { layout, logoSize, minTouchTarget, readingWidth, spacing, typography } from '@/theme';
import { createStyles, useScheme } from '@/theme/theme-context';
import { haptics } from '@/utils/haptics';

const linkHeight = Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android });

export default function OnboardingScreen() {
  const { session } = useAuth();
  const styles = useStyles();
  const scheme = useScheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  useCopy(); // redraw when new wording arrives
  const scale = useScale();
  const onboardingSlides = getOnboardingSlides();
  const { padding } = useLayout();
  const column = { width: '100%', maxWidth: layout.contentMaxWidth + padding * 2, alignSelf: 'center', paddingHorizontal: padding } as const;
  const listRef = useRef<FlatList>(null);
  const [scrollX] = useState(() => new Animated.Value(0));
  const [page, setPage] = useState(0);
  const lastPage = onboardingSlides.length - 1;
  const isLast = page === lastPage;

  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      const next = Math.min(lastPage, Math.max(0, Math.round(value / width)));
      setPage((current) => {
        if (current !== next) haptics.selection();
        return next;
      });
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, width, lastPage]);

  const onNext = () => {
    if (isLast) {
      router.push('/sign-up');
    } else {
      listRef.current?.scrollToOffset({ offset: (page + 1) * width, animated: true });
    }
  };

  const heroOpacity = scrollX.interpolate({ inputRange: [0, width], outputRange: [1, 0], extrapolate: 'clamp' });

  // A signed-in person has no use for the welcome slides, even when Back leads here.
  if (session) return <Redirect href="/" />;

  return (
    <View style={styles.root}>
      <GlowBackground variant="onboarding" />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: heroOpacity }]} pointerEvents="none">
        <GlowBackground variant="onboardingHero" />
      </Animated.View>
      <Animated.FlatList
        ref={listRef}
        style={styles.list}
        data={onboardingSlides}
        keyExtractor={(slide) => slide.id}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: false })}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index: i }) => (
          <View style={{ width }}>
            {i === 0 ? (
              <View style={[styles.brand, { top: insets.top + spacing.xxxl * 2 }]}>
                <Logo size={logoSize.sm} />
                <AppText variant="wordmark" color={scheme === 'light' ? 'textPrimary' : 'brandText'}>
                  Doon
                </AppText>
              </View>
            ) : null}
            <View style={[styles.copyArea, column]}>
              <View style={[styles.titleBox, { minHeight: typography.title2.lineHeight * scale * 2 }]}>
                <AppText variant="title2" balanced style={styles.title} accessibilityRole="header">
                  {item.title}
                </AppText>
              </View>
              <View style={{ minHeight: typography.subhead.lineHeight * scale * 3 }}>
                <AppText variant="subhead" color="textSecondary" balanced style={styles.body}>
                  {item.body}
                </AppText>
              </View>
            </View>
          </View>
        )}
      />
      <View style={[styles.footer, column, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm }]}>
        <View style={styles.dots}>
          <PageDots count={onboardingSlides.length} scrollX={scrollX} pageWidth={width} current={page} />
        </View>
        <Button label={isLast ? 'Get started' : 'Next'} onPress={onNext} />
        <PressableFeedback
          accessibilityRole="link"
          accessibilityLabel="Already have an account? Sign in"
          onPress={() => router.push('/sign-in')}
          style={styles.link}>
          <AppText variant="footnoteMedium" color="textSecondary">
            Already have an account?{' '}
            <AppText variant="footnoteMedium" color="brandText">
              Sign in
            </AppText>
          </AppText>
        </PressableFeedback>
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  brand: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  list: { flex: 1 },
  copyArea: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    // Fixed gaps on every slide: headline to body 12, body to dots 32, dots to the button 24.
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  titleBox: { justifyContent: 'flex-end' },
  title: { maxWidth: readingWidth.headline },
  body: { maxWidth: readingWidth.body },
  // Centred under the text, with 24 between the dots and the button.
  dots: { marginBottom: spacing.md, alignItems: 'center' },
  footer: { paddingHorizontal: spacing.lg, gap: spacing.md },
  link: { minHeight: linkHeight, alignItems: 'center', justifyContent: 'center' },
}));
