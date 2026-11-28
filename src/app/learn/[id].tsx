import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ArticleActionBar } from '@/components/article-action-bar';
import { ArticleHeader } from '@/components/article-header';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { getLessonArticle } from '@/data/articles';
import { spacing } from '@/theme';
import { openWebUrl } from '@/utils/safe-open';
import { useCopy } from '@/lib/copy';

export default function LearnArticleScreen() {
  const t = useCopy();
  const { id } = useLocalSearchParams<{ id: string }>();
  const article = getLessonArticle(id);

  if (!article) {
    return (
      <Screen topOffset={spacing.lg}>
        <BackButton />
        <StateMessage kind="empty" title={t('lesson.notFound.title')} body={t('lesson.notFound.body')} />
      </Screen>
    );
  }

  const { lesson, body, next } = article;

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      footer={
        body.sourceUrl ? (
          <ArticleActionBar
            label={`Read the full lesson on ${lesson.source}`}
            icon={require('@/assets/icons/arrow-up-right.svg')}
            onPress={() => openWebUrl(body.sourceUrl)}
          />
        ) : next ? (
          <ArticleActionBar
            label={`Next: ${next.title}`}
            icon={require('@/assets/icons/article-arrow-next.svg')}
            onPress={() => router.replace({ pathname: '/learn/[id]', params: { id: next.id } })}
          />
        ) : undefined
      }>
      <View style={styles.stack}>
        <ArticleHeader
          byline={`${lesson.source}${lesson.minutes ? ` · ${lesson.minutes} min read` : ''}`}
          title={lesson.title}
          image={lesson.cover}
        />
        {body.sections.length === 0 ? (
          <AppText variant="articleBody" color="articleBody">
            {body.summary}
          </AppText>
        ) : null}
        {body.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <AppText variant="articleHeading" accessibilityRole="header">
              {section.heading}
            </AppText>
            <AppText variant="articleBody" color="articleBody">
              {section.body}
            </AppText>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.xxl },
  section: { gap: spacing.sm },
});
