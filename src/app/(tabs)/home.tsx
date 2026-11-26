import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { HomeHeader } from '@/components/home-header';
import { LessonCard } from '@/components/lesson-card';
import { MarketAlertCard } from '@/components/market-alert-card';
import { MarketTile, useMarketTileWidth } from '@/components/market-tile';
import { NewsCard } from '@/components/news-card';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { SignalCard } from '@/components/signal-card';
import { StateMessage } from '@/components/state-message';
import { getActiveSignals, getLessons, getMarketAlert, getMarketNews, getTopMarkets } from '@/data/catalogue';
import { useLive } from '@/data/live';
import { useLayout } from '@/hooks/use-layout';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useColors } from '@/theme/theme-context';
import { haptics } from '@/utils/haptics';

const dateLabel = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export default function HomeScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  useLive();
  const colors = useColors();
  const tileWidth = useMarketTileWidth();
  const { padding } = useLayout();
  const bleed = { marginHorizontal: -padding };
  const rail = { paddingHorizontal: padding };
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    haptics.light();
    setTimeout(() => setRefreshing(false), 600);
  }, []);

  const { markets: userMarkets, watchlist } = useSetup();
  const alert = getMarketAlert(userMarkets, watchlist);
  const markets = getTopMarkets();
  const signals = getActiveSignals();
  const news = getMarketNews().slice(0, 3);
  const lessons = getLessons().slice(0, 3);

  return (
    <Screen
      scroll
      tabBarClearance
     
      topOffset={spacing.sm}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.brandText}
          colors={[colors.brandText]}
          progressBackgroundColor={colors.surface}
        />
      }>
      <HomeHeader dateLabel={dateLabel()} onProfile={() => router.push('/profile')} />

      {alert ? (
        <View style={styles.section}>
          <MarketAlertCard alert={alert} />
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="headlineMedium" accessibilityRole="header">
          Top markets
        </AppText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={tileWidth + spacing.sm}
          snapToAlignment="start"
          accessibilityHint="Scroll sideways for more markets"
          style={bleed}
          contentContainerStyle={[styles.rail, rail]}>
          {markets.map((quote) => (
            <MarketTile key={quote.symbol} quote={quote} />
          ))}
        </ScrollView>
      </View>

      <View style={styles.section}>
        <SectionHeader title="Active signals" onAction={() => router.navigate('/signals')} />
        {signals.length === 0 ? (
          <StateMessage
            kind="empty"
            icon={require('@/assets/icons/empty-bolt.svg')}
            iconSize="sm"
            iconFill="surfaceAlt"
            title="No active signals right now"
            body="The market is quiet now. We'll notify you when the next one is live."
            actionLabel="See recent results"
            actionStyle="link"
            onAction={() => router.push('/stats')}
          />
        ) : (
          <View style={styles.stack}>
            {signals.map((signal) => (
              <SignalCard key={signal.id} signal={signal} />
            ))}
            <AppText variant="caption" color="textTertiary">
              Not financial advice. Trading carries risk.
            </AppText>
          </View>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title="Market news" onAction={() => router.navigate('/explore')} />
        <NewsCard items={news} />
      </View>

      <View style={styles.section}>
        <SectionHeader title="Learn" onAction={() => router.navigate('/explore')} />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={bleed}
          contentContainerStyle={[styles.rail, rail]}>
          {lessons.map((lesson) => (
            <LessonCard key={lesson.id} lesson={lesson} />
          ))}
        </ScrollView>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: spacing.xxxl, gap: spacing.md },
  stack: { gap: spacing.md },
  bleed: { marginHorizontal: -spacing.lg },
  rail: { paddingHorizontal: spacing.lg, gap: spacing.sm },
});
