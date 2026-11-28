import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ArticleActionBar } from '@/components/article-action-bar';
import { ArticleHeader } from '@/components/article-header';
import { ArticleRelatedSignal } from '@/components/article-related-signal';
import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { getNewsArticle } from '@/data/articles';
import { spacing } from '@/theme';
import { openWebUrl } from '@/utils/safe-open';
import { useCopy } from '@/lib/copy';

export default function NewsArticleScreen() {
  const t = useCopy();
  const { id } = useLocalSearchParams<{ id: string }>();
  const article = getNewsArticle(id);

  if (!article) {
    return (
      <Screen topOffset={spacing.lg}>
        <BackButton />
        <StateMessage kind="empty" title={t('news.notFound.title')} body={t('news.notFound.body')} />
      </Screen>
    );
  }

  const { item, body } = article;

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      footer={
        <ArticleActionBar
          label={`Read full story on ${item.source}`}
          icon={require('@/assets/icons/arrow-up-right.svg')}
          onPress={() => openWebUrl(body.sourceUrl)}
        />
      }>
      <View style={styles.stack}>
        <ArticleHeader chip={item.category} byline={`${item.source} · ${item.postedAgo}`} title={item.headline} image={item.image} />
        {body.paragraphs.map((paragraph, index) => (
          <AppText key={index} variant="articleBody" color="articleBody">
            {paragraph}
          </AppText>
        ))}
        {body.relatedSignal ? <ArticleRelatedSignal signal={body.relatedSignal} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
});
