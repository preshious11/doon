import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import { TypeChip } from '@/components/type-chip';
import type { NewsItem } from '@/data/types';
import { newsThumb, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function SignalDetailNewsRow({ item }: { item: NewsItem }) {
  const styles = useStyles();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${item.category}, ${item.source}, ${item.postedAgo}. ${item.headline}`}
      onPress={() => router.push({ pathname: '/news/[id]', params: { id: item.id } })}
      style={styles.card}>
      <MediaImage uri={item.image} style={styles.thumb} />
      <View style={styles.text}>
        <View style={styles.meta}>
          <TypeChip label={item.category} />
          <AppText variant="caption" color="textSecondary" numberOfLines={1} style={styles.source}>
            {item.source} · {item.postedAgo}
          </AppText>
        </View>
        <AppText variant="calloutSemibold">{item.headline}</AppText>
      </View>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  card: { flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md },
  thumb: { width: newsThumb.width, height: newsThumb.height, flexShrink: 0 },
  text: { flex: 1, gap: spacing.sm },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flexShrink: 1 },
}));
