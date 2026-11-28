import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { NewsItem } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { trimToSentence } from '@/utils/text';
import { openWebUrl } from '@/utils/safe-open';

const SUMMARY_CHARS = 500;

export function NewsCard({ items }: { items: NewsItem[] }) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <View key={item.id} style={styles.card}>
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel={`${item.source}, ${item.postedAgo}. ${item.headline}`}
            onPress={() => router.push({ pathname: '/news/[id]', params: { id: item.id } })}
            style={styles.body}>
            {item.image ? <MediaImage uri={item.image} style={styles.image} /> : null}
            <AppText variant="caption" color="textTertiary" numberOfLines={1}>
              {item.source} · {item.postedAgo}
            </AppText>
            <AppText variant="headline" numberOfLines={2}>
              {item.headline}
            </AppText>
            {item.summary ? (
              <AppText variant="footnote" color="textSecondary" numberOfLines={4}>
                {trimToSentence(item.summary, SUMMARY_CHARS)}
              </AppText>
            ) : null}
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
    gap: spacing.md,
  },
  body: { gap: spacing.sm },
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.sm },
  link: { minHeight: 44, justifyContent: 'center' },
}));
