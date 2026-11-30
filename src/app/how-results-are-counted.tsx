import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import { spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type Method = { version: number; title: string; sections: { heading: string; text: string }[] };

async function loadMethod(): Promise<Method> {
  const { data, error } = await supabase.from('results_method').select('version, title, sections').order('version', { ascending: false }).limit(1).single();
  if (error) throw new Error(error.message);
  return data as Method;
}

// The text is written in the backend and versioned, so a change to how results are counted is a new version.
export default function HowResultsAreCountedScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { result, reload } = useRemote(loadMethod, []);

  return (
    <Screen scroll topOffset={spacing.lg}>
      <View style={styles.header}>
        <BackButton />
        {result.state === 'ready' ? (
          <AppText variant="title" accessibilityRole="header">
            {result.data.title}
          </AppText>
        ) : null}
      </View>
      {result.state === 'loading' ? <StateMessage kind="loading" label={t('results.loading')} /> : null}
      {result.state === 'error' ? <StateMessage kind="error" title={t('method.error')} actionLabel={t('results.retry')} onAction={reload} actionStyle="link" /> : null}
      {result.state === 'ready' ? (
        <View style={styles.stack}>
          {result.data.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <AppText variant="bodyMedium" accessibilityRole="header">
                {section.heading}
              </AppText>
              <AppText variant="subheadMedium" color="textSecondary">
                {section.text}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const useStyles = createStyles(() => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  section: { gap: spacing.sm },
}));
