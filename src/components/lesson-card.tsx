import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import { TypeChip } from '@/components/type-chip';
import type { Lesson } from '@/data/types';
import { useLayout } from '@/hooks/use-layout';
import { mediaAspect, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

function useLessonCardWidth() {
  const { columnWidth, padding } = useLayout();
  return Math.round((columnWidth - padding * 2) * 0.62);
}

type LessonCardProps = {
  lesson: Lesson;
  full?: boolean;
};

export function LessonCard({ lesson, full = false }: LessonCardProps) {
  const styles = useStyles();
  const railWidth = useLessonCardWidth();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${lesson.level} lesson: ${lesson.title}, ${lesson.source}${lesson.minutes ? `, ${lesson.minutes} minutes` : ''}`}
      onPress={() => router.push({ pathname: '/learn/[id]', params: { id: lesson.id } })}
      style={[styles.card, full ? null : { width: railWidth }]}>
      <MediaImage uri={lesson.cover} style={full ? styles.imageFull : styles.imageRail} />
      <View style={styles.meta}>
        <TypeChip label={lesson.level} />
        <AppText variant="caption" color="textTertiary" numberOfLines={1} style={styles.source}>
          {lesson.source}
          {lesson.minutes ? ` · ${lesson.minutes} min` : ''}
        </AppText>
      </View>
      <AppText variant="headline" numberOfLines={3}>
        {lesson.title}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  imageRail: { aspectRatio: mediaAspect },
  imageFull: { aspectRatio: mediaAspect },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flexShrink: 1 },
}));
