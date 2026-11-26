import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import { TypeChip } from '@/components/type-chip';
import type { NewsItem } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function NewsCard({ items }: { items: NewsItem[] }) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <PressableFeedback
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={`${item.category}, ${item.source}, ${item.postedAgo}. ${item.headline}`}
          onPress={() => router.push({ pathname: '/news/[id]', params: { id: item.id } })}
          style={styles.card}>
          <View style={styles.text}>
            <View style={styles.meta}>
              <TypeChip label={item.category} />
              <AppText variant="caption" color="textTertiary" numberOfLines={1} style={styles.source}>
                {item.source} · {item.postedAgo}
              </AppText>
            </View>
            <AppText variant="headline" numberOfLines={4}>
              {item.headline}
            </AppText>
          </View>
          <MediaImage uri={item.image} style={styles.thumb} />
        </PressableFeedback>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  list: { gap: spacing.md },
  card: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  text: { flex: 1, gap: spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flexShrink: 1 },
  thumb: { width: '26%', aspectRatio: 1, alignSelf: 'flex-start' },
}));
