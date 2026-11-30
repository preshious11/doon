import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { sentimentForMarkets, sentimentLabelKey, sentimentVisible, SENTIMENT_CREDIT_URL, SENTIMENT_KEY, type SentimentRow } from '@/lib/sentiment';
import { formatWhen } from '@/lib/signal-history';
import { supabase } from '@/lib/supabase';
import { useSetup } from '@/state/setup-context';
import { radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { openWebUrl } from '@/utils/safe-open';

async function loadSentiment(): Promise<SentimentRow | null> {
  const { data, error } = await supabase.from('market_context').select('value, label, observed_at').eq('key', SENTIMENT_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as SentimentRow | null;
}

/** A small card with the Bitcoin fear and greed index. Shown only to people who follow crypto, and hidden when the value is old or cannot be loaded. */
export function SentimentCard() {
  const t = useCopy();
  const styles = useStyles();
  const { markets } = useSetup();
  const { result } = useRemote(loadSentiment, []);

  // A failure is not shown as an error: the card is extra, so it simply stays away.
  if (!sentimentForMarkets(markets) || result.state !== 'ready' || !sentimentVisible(result.data, new Date())) return null;
  const row = result.data as SentimentRow;
  const labelKey = sentimentLabelKey(row.label);

  return (
    <View style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary" accessibilityRole="header">
        {t('sentiment.title')}
      </AppText>
      <View style={styles.valueRow} accessible accessibilityLabel={t('sentiment.a11y', { value: row.value, label: labelKey ? t(labelKey) : row.label })}>
        <AppText variant="title3Bold" tabular>
          {t('sentiment.value', { value: row.value })}
        </AppText>
        <AppText variant="bodyMedium">{labelKey ? t(labelKey) : row.label}</AppText>
      </View>
      <AppText variant="caption" color="textTertiary">
        {t('sentiment.updated', { when: formatWhen(row.observed_at) })}
      </AppText>
      <PressableFeedback accessibilityRole="link" accessibilityLabel={t('sentiment.credit')} onPress={() => openWebUrl(SENTIMENT_CREDIT_URL)} style={styles.credit}>
        <AppText variant="caption" color="link">
          {t('sentiment.credit')}
        </AppText>
      </PressableFeedback>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
  valueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.md },
  credit: { minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
}));
