import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import { SourceLogoPlate } from '@/components/source-logo-plate';
import { TypeChip } from '@/components/type-chip';
import type { NewsItem } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { openWebUrl } from '@/utils/safe-open';
import { trimToSentence } from '@/utils/text';

const SUMMARY_CHARS = 500;

// The card from the design: the text on the left, a small square image on the right. The summary and the link to the
// publisher sit under the headline.
export function NewsCard({ items }: { items: NewsItem[] }) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <View key={item.id} style={styles.card}>
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel={`${item.category}, ${item.source}, ${item.postedAgo}. ${item.headline}`}
            onPress={() => router.push({ pathname: '/news/[id]', params: { id: item.id } })}
            style={styles.row}>
            <View style={styles.text}>
              <View style={styles.meta}>
                <TypeChip label={item.category} />
                <AppText variant="caption" color="textTertiary" numberOfLines={1} style={styles.source}>
                  {item.source} · {item.postedAgo}
                </AppText>
              </View>
              <AppText variant="headline" numberOfLines={3}>
                {item.headline}
              </AppText>
              {item.summary ? (
                <AppText variant="footnote" color="textSecondary" numberOfLines={3}>
                  {trimToSentence(item.summary, SUMMARY_CHARS)}
                </AppText>
              ) : null}
            </View>
            {item.image ? <MediaImage uri={item.image} style={styles.thumb} /> : <SourceLogoPlate source={item.source} />}
          </PressableFeedback>
          {item.url ? (
            <PressableFeedback
              accessibilityRole="link"
              accessibilityLabel={`Read full story on ${item.source}`}
              onPress={() => openWebUrl(item.url)}
              style={styles.link}>
              <AppText variant="footnoteMedium" color="link">
                Read full story on {item.source}
              </AppText>
            </PressableFeedback>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  list: { gap: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
  text: { flex: 1, gap: spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flexShrink: 1 },
  thumb: { width: '26%', aspectRatio: 1, alignSelf: 'flex-start' },
  link: { minHeight: 44, justifyContent: 'center' },
}));
