import { useLocalSearchParams } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { HelpArticleScreen } from '@/components/help-article';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { getHelpArticle } from '@/data/help';
import { spacing } from '@/theme';

export default function HelpTopicScreen() {
  const { topic } = useLocalSearchParams<{ topic: string }>();
  const article = getHelpArticle(topic);

  if (!article) {
    return (
      <Screen topOffset={spacing.lg}>
        <BackButton />
        <StateMessage kind="error" title="Topic not found" body="This help topic is not available." />
      </Screen>
    );
  }

  return <HelpArticleScreen article={article} />;
}
