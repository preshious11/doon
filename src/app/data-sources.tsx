import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import { radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { openWebUrl } from '@/utils/safe-open';

type Source = { id: string; name: string; credit: string; url: string | null };

async function loadSources(): Promise<Source[]> {
  const { data, error } = await supabase.from('data_sources').select('id, name, credit, url').order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []) as Source[];
}

// Profile > About > Data sources. The credits come from the backend.
export default function DataSourcesScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { result, reload } = useRemote(loadSources, []);

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            {t('about.title')}
          </AppText>
        </View>
      }>
      {result.state === 'loading' ? <StateMessage kind="loading" label={t('results.loading')} /> : null}
      {result.state === 'error' ? <StateMessage kind="error" title={t('about.error')} actionLabel={t('results.retry')} onAction={reload} actionStyle="link" /> : null}
      {result.state === 'ready' && result.data.length === 0 ? <StateMessage kind="empty" title={t('about.empty')} /> : null}
      {result.state === 'ready' && result.data.length > 0 ? (
        <View style={styles.stack}>
          {result.data.map((source) => (
            <View key={source.id} style={styles.card}>
              <AppText variant="bodyMedium">{source.name}</AppText>
              {source.url ? (
                <PressableFeedback accessibilityRole="link" accessibilityLabel={source.credit} onPress={() => openWebUrl(source.url)} style={styles.link}>
                  <AppText variant="subhead" color="link">
                    {source.credit}
                  </AppText>
                </PressableFeedback>
              ) : (
                <AppText variant="subhead" color="textSecondary">
                  {source.credit}
                </AppText>
              )}
            </View>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
  link: { minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
}));
