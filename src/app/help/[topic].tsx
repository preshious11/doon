import { useLocalSearchParams } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { HelpArticleScreen } from '@/components/help-article';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { getHelpArticle } from '@/data/help';
import { spacing } from '@/theme';
import { useCopy } from '@/lib/copy';

export default function HelpTopicScreen() {
  const t = useCopy();
  const { topic } = useLocalSearchParams<{ topic: string }>();
  const article = getHelpArticle(topic);

  if (!article) {
    return (
      <Screen topOffset={spacing.lg}>
        <BackButton />
        <StateMessage kind="error" title={t('help.notFound.title')} body={t('help.notFound.body')} />
      </Screen>
    );
  }

  return <HelpArticleScreen article={article} />;
}
