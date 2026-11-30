import { useSetup } from '@/state/setup-context';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { NotificationBell } from '@/components/notification-bell';
import { HeaderActions, HeaderButton, ScreenHeader } from '@/components/header-actions';
import { LessonCard } from '@/components/lesson-card';
import { NewsCard } from '@/components/news-card';
import { Screen } from '@/components/screen';
import { SentimentCard } from '@/components/sentiment-card';
import { SegmentedControl } from '@/components/segmented-control';
import { getLessons, getMarketNews } from '@/data/catalogue';
import { useLive } from '@/data/live';
import { useRefresh } from '@/hooks/use-refresh';
import { spacing } from '@/theme';

type Section = 'news' | 'learn';

const sections: readonly { id: Section; label: string }[] = [
  { id: 'news', label: 'News' },
  { id: 'learn', label: 'Learn' },
];

export default function ExploreScreen() {
  useLive();
  const { markets: userMarkets } = useSetup();
  const [section, setSection] = useState<Section>('news');
  const refreshControl = useRefresh();

  return (
    <Screen scroll tabBarClearance topOffset={spacing.sm} refreshControl={refreshControl}
      header={
        <ScreenHeader
          title="Explore"
          actions={
            <HeaderActions>
              <NotificationBell />
              <HeaderButton
                accessibilityLabel="Profile"
                icon={require('@/assets/icons/user.svg')}
                onPress={() => router.push('/profile')}
              />
            </HeaderActions>
          }
        />
      }>

      <View style={styles.control}>
        <SegmentedControl options={sections} selected={section} onSelect={setSection} />
      </View>
      {section === 'news' ? (
        <View style={styles.list}>
          <SentimentCard />
          <NewsCard items={getMarketNews(userMarkets)} />
        </View>
      ) : (
        <View style={styles.list}>
          {getLessons(userMarkets).map((lesson) => (
            <LessonCard key={lesson.id} lesson={lesson} full />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  control: { marginTop: spacing.xxl },
  list: { marginTop: spacing.xxl, gap: spacing.md },
});
