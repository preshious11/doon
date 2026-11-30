import { router } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { HomeHeader } from '@/components/home-header';
import { LessonCard } from '@/components/lesson-card';
import { MarketAlertCard } from '@/components/market-alert-card';
import { MarketTile, useMarketTileWidth } from '@/components/market-tile';
import { NewsCard } from '@/components/news-card';
import { QuietSummary } from '@/components/quiet-summary';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { SignalCard } from '@/components/signal-card';
import { StateMessage } from '@/components/state-message';
import { getActiveSignals, getLessons, getMarketAlert, getMarketNews, getTopMarkets } from '@/data/catalogue';
import { useLive } from '@/data/live';
import { useLayout } from '@/hooks/use-layout';
import { useRefresh } from '@/hooks/use-refresh';
import { maybeShowPermissionSheet } from '@/lib/notifications';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useCopy } from '@/lib/copy';
import { emptyReason, emptyWording } from '@/lib/empty-state';

const dateLabel = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export default function HomeScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const { session } = useAuth();
  const userId = session?.user.id;
  useEffect(() => {
    // Doon's own notification sheet, shown once per install.
    if (userId) void maybeShowPermissionSheet(userId).catch(() => undefined);
  }, [userId]);
  const tileWidth = useMarketTileWidth();
  const { padding } = useLayout();
  const bleed = { marginHorizontal: -padding };
  const rail = { paddingHorizontal: padding };
  const refreshControl = useRefresh();

  const { markets: userMarkets, watchlist } = useSetup();
  const alert = getMarketAlert(userMarkets, watchlist);
  const markets = getTopMarkets(userMarkets);
  const signals = getActiveSignals(userMarkets);
  const closedWording = signals.length === 0 ? emptyWording(emptyReason('all', userMarkets, new Date()), t) : null;
  const news = getMarketNews(userMarkets).slice(0, 3);
  const lessons = getLessons(userMarkets).slice(0, 3);

  return (
    <Screen
      scroll
      tabBarClearance
      topOffset={spacing.sm}
      refreshControl={refreshControl}
      header={
        <HomeHeader dateLabel={dateLabel()} onProfile={() => router.push('/profile')} />
      }>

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
          <>
          <StateMessage
            kind="empty"
            icon={require('@/assets/icons/empty-bolt.svg')}
            iconSize="sm"
            iconFill="surfaceAlt"
            title={closedWording?.title ?? t('home.empty.title')}
            body={closedWording?.body ?? t('home.empty.body')}
            actionLabel={t('home.empty.action')}
            actionStyle="link"
            onAction={() => router.push('/stats')}
          />
          <QuietSummary />
          </>
        ) : (
          <View style={styles.stack}>
            {signals.map((signal) => (
              <SignalCard key={signal.id} signal={signal} />
            ))}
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
